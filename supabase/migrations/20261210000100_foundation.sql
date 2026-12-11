-- =============================================================================
-- GharSaathi — Migration 1: foundation
-- Roles, profiles, private contact data, locations, admin audit log.
--
-- Security model:
--   * RLS is enabled on every table in `public`.
--   * Helper functions live in the `private` schema, which is NOT exposed
--     through the Data API, and run as SECURITY DEFINER with an empty
--     search_path so they cannot be hijacked.
--   * Privileged writes (roles, admin decisions) only happen through
--     functions that check authorisation and write the audit log in the same
--     transaction. Clients get no direct INSERT/UPDATE/DELETE on those tables.
-- =============================================================================

create extension if not exists btree_gist with schema extensions;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to authenticated; -- needed so RLS policies can call helpers

-- -----------------------------------------------------------------------------
-- Enums
-- -----------------------------------------------------------------------------
create type public.app_role as enum (
  'customer',
  'house_helper',
  'nurse',
  'physiotherapist',
  'admin'
);

create type public.verification_status as enum (
  'not_submitted',
  'pending',
  'verified',
  'rejected',
  'resubmission_required'
);

create type public.app_locale as enum ('en', 'ur');

-- -----------------------------------------------------------------------------
-- Shared trigger: updated_at
-- -----------------------------------------------------------------------------
create function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Locations (public reference data)
-- -----------------------------------------------------------------------------
create table public.cities (
  id         smallint generated always as identity primary key,
  slug       text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name       text not null,
  name_ur    text,
  is_active  boolean not null default true,
  sort_order smallint not null default 0
);

create table public.areas (
  id        integer generated always as identity primary key,
  city_id   smallint not null references public.cities (id) on delete restrict,
  slug      text not null check (slug ~ '^[a-z0-9-]+$'),
  name      text not null,
  name_ur   text,
  is_active boolean not null default true,
  unique (city_id, slug)
);
create index areas_city_id_idx on public.areas (city_id);

-- -----------------------------------------------------------------------------
-- Profiles: display-safe data only (no phone, CNIC or address here)
-- -----------------------------------------------------------------------------
create table public.profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 2 and 80),
  avatar_path  text,
  city_id      smallint references public.cities (id) on delete set null,
  area_id      integer references public.areas (id) on delete set null,
  locale       public.app_locale not null default 'en',
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index profiles_city_id_idx on public.profiles (city_id);
create index profiles_area_id_idx on public.profiles (area_id);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Private contact data: owner + admin only
-- -----------------------------------------------------------------------------
create table public.user_private (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  full_legal_name   text check (char_length(full_legal_name) between 2 and 120),
  -- Pakistani mobile in E.164, e.g. +923001234567. Collected at sign-up but
  -- NOT verified until an SMS provider is configured.
  phone             text check (phone ~ '^\+923[0-9]{9}$'),
  phone_verified_at timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create trigger user_private_set_updated_at
  before update on public.user_private
  for each row execute function private.set_updated_at();

-- Changing the phone number always invalidates any previous verification.
create function private.reset_phone_verification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.phone is distinct from old.phone then
    new.phone_verified_at := null;
  end if;
  return new;
end;
$$;

create trigger user_private_reset_phone_verification
  before update of phone on public.user_private
  for each row execute function private.reset_phone_verification();

-- -----------------------------------------------------------------------------
-- Roles: one account may hold several roles
-- -----------------------------------------------------------------------------
create table public.user_roles (
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       public.app_role not null,
  granted_at timestamptz not null default now(),
  granted_by uuid references auth.users (id) on delete set null,
  primary key (user_id, role)
);
create index user_roles_role_idx on public.user_roles (role);

-- -----------------------------------------------------------------------------
-- Admin audit log: append-only
-- -----------------------------------------------------------------------------
create table public.admin_audit_logs (
  id           bigint generated always as identity primary key,
  admin_id     uuid references auth.users (id) on delete set null,
  action       text not null,
  target_table text not null,
  target_id    text not null,
  before_data  jsonb,
  after_data   jsonb,
  reason       text,
  created_at   timestamptz not null default now()
);
create index admin_audit_logs_target_idx on public.admin_audit_logs (target_table, target_id);
create index admin_audit_logs_admin_idx on public.admin_audit_logs (admin_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Authorisation helpers (private schema)
-- -----------------------------------------------------------------------------
create function private.has_role(check_role public.app_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles
    where user_id = (select auth.uid()) and role = check_role
  );
$$;

create function private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role('admin');
$$;

revoke all on function private.has_role(public.app_role) from public;
revoke all on function private.is_admin() from public;
grant execute on function private.has_role(public.app_role) to authenticated;
grant execute on function private.is_admin() to authenticated;

-- Internal: write an audit entry. Not callable by clients.
create function private.log_admin_action(
  p_action text,
  p_target_table text,
  p_target_id text,
  p_before jsonb default null,
  p_after jsonb default null,
  p_reason text default null
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.admin_audit_logs (admin_id, action, target_table, target_id, before_data, after_data, reason)
  values ((select auth.uid()), p_action, p_target_table, p_target_id, p_before, p_after, p_reason);
$$;
revoke all on function private.log_admin_action(text, text, text, jsonb, jsonb, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- New-user bootstrap: create profile, private row and the chosen role.
-- Metadata comes from the client, so it is validated here: only non-admin
-- roles can be self-selected; anything else falls back to `customer`.
-- -----------------------------------------------------------------------------
create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_role public.app_role;
  v_name text := nullif(trim(meta ->> 'display_name'), '');
  v_phone text := nullif(trim(meta ->> 'phone'), '');
begin
  v_role := case meta ->> 'signup_role'
    when 'house_helper'    then 'house_helper'::public.app_role
    when 'nurse'           then 'nurse'::public.app_role
    when 'physiotherapist' then 'physiotherapist'::public.app_role
    else 'customer'::public.app_role
  end;

  if v_name is null or char_length(v_name) < 2 then
    v_name := split_part(coalesce(new.email, 'User'), '@', 1);
  end if;
  if char_length(v_name) < 2 then
    v_name := 'User';
  end if;

  -- Ignore a malformed phone rather than blocking sign-up; the app validates it.
  if v_phone is not null and v_phone !~ '^\+923[0-9]{9}$' then
    v_phone := null;
  end if;

  insert into public.profiles (id, display_name) values (new.id, left(v_name, 80));
  insert into public.user_private (user_id, phone) values (new.id, v_phone);
  insert into public.user_roles (user_id, role) values (new.id, v_role);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- -----------------------------------------------------------------------------
-- RPC: a signed-in user adds a non-admin role to their own account.
-- -----------------------------------------------------------------------------
create function public.request_role(p_role public.app_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_role = 'admin' then
    raise exception 'The admin role cannot be self-assigned' using errcode = '42501';
  end if;

  insert into public.user_roles (user_id, role)
  values ((select auth.uid()), p_role)
  on conflict do nothing;
end;
$$;
revoke all on function public.request_role(public.app_role) from public, anon;
grant execute on function public.request_role(public.app_role) to authenticated;

-- RPC: an admin grants or revokes any role. Audited.
create function public.admin_set_role(p_user_id uuid, p_role public.app_role, p_grant boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if not p_grant and p_user_id = (select auth.uid()) and p_role = 'admin' then
    raise exception 'Admins cannot remove their own admin role' using errcode = '42501';
  end if;

  if p_grant then
    insert into public.user_roles (user_id, role, granted_by)
    values (p_user_id, p_role, (select auth.uid()))
    on conflict do nothing;
  else
    delete from public.user_roles where user_id = p_user_id and role = p_role;
  end if;

  perform private.log_admin_action(
    case when p_grant then 'role.grant' else 'role.revoke' end,
    'user_roles', p_user_id::text, null,
    jsonb_build_object('role', p_role), p_reason
  );
end;
$$;
revoke all on function public.admin_set_role(uuid, public.app_role, boolean, text) from public, anon;
grant execute on function public.admin_set_role(uuid, public.app_role, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Row Level Security
-- -----------------------------------------------------------------------------
alter table public.cities           enable row level security;
alter table public.areas            enable row level security;
alter table public.profiles         enable row level security;
alter table public.user_private     enable row level security;
alter table public.user_roles       enable row level security;
alter table public.admin_audit_logs enable row level security;

-- Locations: everyone may read active rows; admins manage them (and, through
-- the "admin write" policy, also see inactive rows).
-- NOTE: policies that apply to `anon` must not call private.* helpers — anon
-- has no USAGE on the private schema.
create policy "cities: public read" on public.cities
  for select to anon, authenticated using (is_active);
create policy "cities: admin write" on public.cities
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

create policy "areas: public read" on public.areas
  for select to anon, authenticated using (is_active);
create policy "areas: admin write" on public.areas
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- Profiles: owner and admins. (Public provider visibility is added with the
-- provider tables, scoped to verified, listed providers only.)
create policy "profiles: owner or admin read" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select private.is_admin()));
create policy "profiles: owner update" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Private contact data: owner and admins only.
create policy "user_private: owner or admin read" on public.user_private
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "user_private: owner update" on public.user_private
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Roles: read own (or all, for admins). No direct writes — use the RPCs.
create policy "user_roles: owner or admin read" on public.user_roles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

-- Audit log: admins read; nobody writes directly.
create policy "admin_audit_logs: admin read" on public.admin_audit_logs
  for select to authenticated using ((select private.is_admin()));

-- -----------------------------------------------------------------------------
-- Table privileges (defence in depth on top of RLS)
-- -----------------------------------------------------------------------------
revoke all on public.profiles, public.user_private, public.user_roles, public.admin_audit_logs from anon;
revoke insert, update, delete, truncate on public.profiles, public.user_private, public.user_roles, public.admin_audit_logs from authenticated;

-- Column-level update grants: users may only edit these fields.
grant update (display_name, avatar_path, city_id, area_id, locale) on public.profiles to authenticated;
grant update (full_legal_name, phone) on public.user_private to authenticated;
-- phone_verified_at stays server-controlled.

revoke insert, update, delete, truncate on public.cities, public.areas from anon;
