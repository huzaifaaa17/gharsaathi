-- GharSaathi NEW PROJECT setup, file 01 of 09. Paste into Dashboard > SQL Editor and click Run (one run).
-- For an EMPTY project only. Run the files in number order. Nothing here deletes data.

create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);

-- ===================== 20261210000100_foundation.sql =====================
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

-- ===================== 20261210000200_identity_verification.sql =====================
-- =============================================================================
-- GharSaathi — Migration 2: identity verification (customers AND providers)
--
-- * Users upload CNIC front/back + a photo to a PRIVATE bucket, under a folder
--   named after their own user id. Storage RLS enforces that folder.
-- * Submission and admin review happen only through SECURITY DEFINER RPCs.
--   Clients have no direct write access to identity_verifications.
-- * This is a manual document review by GharSaathi staff. It is NOT NADRA or
--   police verification, and the UI must never claim otherwise.
-- * The full CNIC number is never stored in an API-exposed table. It lives in
--   private.identity_cnic, encrypted with pgcrypto using a key held in
--   Supabase Vault, plus a keyed HMAC for duplicate detection. The exposed
--   table only carries a masked copy (35202-*******-1). Admins read the full
--   number through an audited RPC.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- Encryption key, generated once inside the database and stored in Vault.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'gharsathi_cnic_key') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'gharsathi_cnic_key',
      'Encrypts CNIC numbers and keys the CNIC duplicate-detection HMAC'
    );
  end if;
end;
$$;

create function private.cnic_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'gharsathi_cnic_key';
$$;
revoke all on function private.cnic_key() from public, anon, authenticated;

create function private.cnic_hmac(p_cnic text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select encode(extensions.hmac(p_cnic, private.cnic_key(), 'sha256'), 'hex');
$$;
revoke all on function private.cnic_hmac(text) from public, anon, authenticated;

create function private.mask_cnic(p_cnic text)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(p_cnic, 5) || '-*******-' || right(p_cnic, 1);
$$;

-- -----------------------------------------------------------------------------
-- Addresses (private). Shared with a provider only after a booking is
-- confirmed — that policy is added in the bookings migration.
-- -----------------------------------------------------------------------------
create table public.addresses (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  label        text not null default 'Home' check (char_length(label) between 1 and 40),
  address_line text not null check (char_length(address_line) between 5 and 300),
  area_id      integer not null references public.areas (id) on delete restrict,
  landmark     text check (char_length(landmark) <= 120),
  is_primary   boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index addresses_user_id_idx on public.addresses (user_id);
create index addresses_area_id_idx on public.addresses (area_id);
create unique index addresses_one_primary_per_user on public.addresses (user_id) where is_primary;

create trigger addresses_set_updated_at
  before update on public.addresses
  for each row execute function private.set_updated_at();

alter table public.addresses enable row level security;

create policy "addresses: owner read" on public.addresses
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "addresses: owner insert" on public.addresses
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "addresses: owner update" on public.addresses
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "addresses: owner delete" on public.addresses
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.addresses from anon;

-- -----------------------------------------------------------------------------
-- Identity verifications: one row per user.
-- -----------------------------------------------------------------------------
create table public.identity_verifications (
  user_id                  uuid primary key references auth.users (id) on delete cascade,
  full_legal_name          text not null check (char_length(full_legal_name) between 2 and 120),
  -- Masked only, e.g. 35202-*******-1. The full number is in private.identity_cnic.
  cnic_masked              text not null check (cnic_masked ~ '^[0-9]{5}-\*{7}-[0-9]$'),
  cnic_front_path          text not null,
  cnic_back_path           text not null,
  photo_path               text not null,
  -- NO ACTION (not RESTRICT) so deleting the auth user can cascade to both tables.
  residential_address_id   uuid not null references public.addresses (id),
  consent_given_at         timestamptz not null,
  consent_version          text not null,
  status                   public.verification_status not null default 'pending',
  submission_count         integer not null default 1,
  submitted_at             timestamptz not null default now(),
  reviewed_by              uuid references auth.users (id) on delete set null,
  reviewed_at              timestamptz,
  review_note              text check (char_length(review_note) <= 1000),
  updated_at               timestamptz not null default now()
);
create index identity_verifications_status_idx on public.identity_verifications (status, submitted_at);
create index identity_verifications_address_idx on public.identity_verifications (residential_address_id);

-- Encrypted CNIC store. The private schema is not exposed through the Data API
-- and clients have no privileges on this table at all.
create table private.identity_cnic (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  cnic_ciphertext bytea not null,
  cnic_hmac       text not null unique,
  updated_at      timestamptz not null default now()
);
revoke all on private.identity_cnic from public, anon, authenticated;

create trigger identity_verifications_set_updated_at
  before update on public.identity_verifications
  for each row execute function private.set_updated_at();

alter table public.identity_verifications enable row level security;

create policy "identity_verifications: owner or admin read" on public.identity_verifications
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

revoke all on public.identity_verifications from anon;
revoke insert, update, delete, truncate on public.identity_verifications from authenticated;

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create function private.identity_status(p_user_id uuid)
returns public.verification_status
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select status from public.identity_verifications where user_id = p_user_id),
    'not_submitted'::public.verification_status
  );
$$;

create function private.is_identity_verified(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.identity_status(p_user_id) = 'verified';
$$;

revoke all on function private.identity_status(uuid) from public;
revoke all on function private.is_identity_verified(uuid) from public;
grant execute on function private.identity_status(uuid) to authenticated;
grant execute on function private.is_identity_verified(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Private storage bucket for identity documents.
-- Path convention: {user_id}/{random}.{ext}
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'identity-documents', 'identity-documents', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
);

-- Owners may upload into their own folder, but not while a submission is
-- pending review or already verified (documents are frozen during review).
create policy "identity-documents: owner upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'identity-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and private.identity_status((select auth.uid())) not in ('pending', 'verified')
  );

create policy "identity-documents: owner or admin read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'identity-documents'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select private.is_admin())
    )
  );

create policy "identity-documents: owner delete when not under review" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'identity-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and private.identity_status((select auth.uid())) not in ('pending', 'verified')
  );
-- No UPDATE policy: files are never overwritten in place; upload a new one.

-- -----------------------------------------------------------------------------
-- RPC: submit (or resubmit) identity verification.
-- -----------------------------------------------------------------------------
create function public.submit_identity_verification(
  p_full_legal_name text,
  p_cnic_number text,
  p_cnic_front_path text,
  p_cnic_back_path text,
  p_photo_path text,
  p_address_line text,
  p_area_id integer,
  p_landmark text,
  p_consent boolean,
  p_consent_version text
)
returns public.verification_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_current public.verification_status;
  v_address_id uuid;
  v_path text;
  v_hmac text;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_consent is distinct from true then
    raise exception 'Explicit consent to identity verification is required' using errcode = '22023';
  end if;
  if p_consent_version is null or char_length(p_consent_version) = 0 then
    raise exception 'Consent version is required' using errcode = '22023';
  end if;

  v_current := private.identity_status(v_uid);
  if v_current in ('pending', 'verified') then
    raise exception 'Verification is already %', v_current using errcode = '55000';
  end if;

  -- Every document must be in the caller's own folder and actually uploaded.
  foreach v_path in array array[p_cnic_front_path, p_cnic_back_path, p_photo_path] loop
    if v_path is null or split_part(v_path, '/', 1) <> v_uid::text then
      raise exception 'Document path must be inside your own folder' using errcode = '42501';
    end if;
    if not exists (
      select 1 from storage.objects
      where bucket_id = 'identity-documents' and name = v_path
    ) then
      raise exception 'Document % has not been uploaded', v_path using errcode = '22023';
    end if;
  end loop;
  if p_cnic_front_path = p_cnic_back_path or p_cnic_front_path = p_photo_path or p_cnic_back_path = p_photo_path then
    raise exception 'Each document must be a different file' using errcode = '22023';
  end if;

  if p_cnic_number is null or p_cnic_number !~ '^[0-9]{5}-[0-9]{7}-[0-9]$' then
    raise exception 'CNIC must be in 12345-1234567-1 format' using errcode = '23514';
  end if;

  v_hmac := private.cnic_hmac(p_cnic_number);
  if exists (
    select 1 from private.identity_cnic
    where cnic_hmac = v_hmac and user_id <> v_uid
  ) then
    raise exception 'This CNIC is already linked to another account' using errcode = '23505';
  end if;

  insert into private.identity_cnic (user_id, cnic_ciphertext, cnic_hmac)
  values (v_uid, extensions.pgp_sym_encrypt(p_cnic_number, private.cnic_key()), v_hmac)
  on conflict (user_id) do update set
    cnic_ciphertext = excluded.cnic_ciphertext,
    cnic_hmac       = excluded.cnic_hmac,
    updated_at      = now();

  -- Residential address becomes the user's primary address.
  update public.addresses set is_primary = false where user_id = v_uid and is_primary;
  insert into public.addresses (user_id, label, address_line, area_id, landmark, is_primary)
  values (v_uid, 'Home', p_address_line, p_area_id, nullif(trim(p_landmark), ''), true)
  returning id into v_address_id;

  -- Also keep the legal name on the private row.
  update public.user_private set full_legal_name = p_full_legal_name where user_id = v_uid;

  insert into public.identity_verifications as iv (
    user_id, full_legal_name, cnic_masked, cnic_front_path, cnic_back_path, photo_path,
    residential_address_id, consent_given_at, consent_version, status, submitted_at
  ) values (
    v_uid, p_full_legal_name, private.mask_cnic(p_cnic_number), p_cnic_front_path, p_cnic_back_path, p_photo_path,
    v_address_id, now(), p_consent_version, 'pending', now()
  )
  on conflict (user_id) do update set
    full_legal_name        = excluded.full_legal_name,
    cnic_masked            = excluded.cnic_masked,
    cnic_front_path        = excluded.cnic_front_path,
    cnic_back_path         = excluded.cnic_back_path,
    photo_path             = excluded.photo_path,
    residential_address_id = excluded.residential_address_id,
    consent_given_at       = excluded.consent_given_at,
    consent_version        = excluded.consent_version,
    status                 = 'pending',
    submitted_at           = now(),
    submission_count       = iv.submission_count + 1,
    reviewed_by            = null,
    reviewed_at            = null,
    review_note            = null;

  return 'pending';
end;
$$;
revoke all on function public.submit_identity_verification(text, text, text, text, text, text, integer, text, boolean, text) from public, anon;
grant execute on function public.submit_identity_verification(text, text, text, text, text, text, integer, text, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: admin decision on a pending submission. Audited.
-- The audit log records the decision only, never CNIC numbers or documents.
-- -----------------------------------------------------------------------------
create function public.admin_review_identity(
  p_user_id uuid,
  p_decision public.verification_status,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.verification_status;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_user_id = (select auth.uid()) then
    raise exception 'Admins cannot review their own verification' using errcode = '42501';
  end if;
  if p_decision not in ('verified', 'rejected', 'resubmission_required') then
    raise exception 'Invalid decision %', p_decision using errcode = '22023';
  end if;
  if p_decision <> 'verified' and (p_note is null or char_length(trim(p_note)) < 5) then
    raise exception 'A reason is required when rejecting or requesting resubmission' using errcode = '22023';
  end if;

  select status into v_before
  from public.identity_verifications
  where user_id = p_user_id
  for update;

  if v_before is null then
    raise exception 'No verification submission for this user' using errcode = 'P0002';
  end if;
  if v_before <> 'pending' then
    raise exception 'Only pending submissions can be reviewed (current: %)', v_before using errcode = '55000';
  end if;

  update public.identity_verifications
  set status = p_decision,
      reviewed_by = (select auth.uid()),
      reviewed_at = now(),
      review_note = nullif(trim(p_note), '')
  where user_id = p_user_id;

  perform private.log_admin_action(
    'identity.review', 'identity_verifications', p_user_id::text,
    jsonb_build_object('status', v_before),
    jsonb_build_object('status', p_decision),
    nullif(trim(p_note), '')
  );
end;
$$;
revoke all on function public.admin_review_identity(uuid, public.verification_status, text) from public, anon;
grant execute on function public.admin_review_identity(uuid, public.verification_status, text) to authenticated;

-- An admin may also revoke an earlier approval (e.g. a fraud report). Audited.
create function public.admin_revoke_identity(p_user_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_reason is null or char_length(trim(p_reason)) < 5 then
    raise exception 'A reason is required' using errcode = '22023';
  end if;

  update public.identity_verifications
  set status = 'resubmission_required', reviewed_by = (select auth.uid()), reviewed_at = now(), review_note = trim(p_reason)
  where user_id = p_user_id and status = 'verified';
  if not found then
    raise exception 'User is not currently verified' using errcode = '55000';
  end if;

  perform private.log_admin_action(
    'identity.revoke', 'identity_verifications', p_user_id::text,
    jsonb_build_object('status', 'verified'),
    jsonb_build_object('status', 'resubmission_required'),
    trim(p_reason)
  );
end;
$$;
revoke all on function public.admin_revoke_identity(uuid, text) from public, anon;
grant execute on function public.admin_revoke_identity(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: an admin reveals the full CNIC of one submission. Every reveal is
-- audited (the audit row never contains the number itself).
-- -----------------------------------------------------------------------------
create function public.admin_reveal_cnic(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cnic text;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;

  select extensions.pgp_sym_decrypt(cnic_ciphertext, private.cnic_key())
    into v_cnic
  from private.identity_cnic
  where user_id = p_user_id;

  if v_cnic is null then
    raise exception 'No CNIC on file for this user' using errcode = 'P0002';
  end if;

  perform private.log_admin_action('identity.cnic_viewed', 'identity_verifications', p_user_id::text);
  return v_cnic;
end;
$$;
revoke all on function public.admin_reveal_cnic(uuid) from public, anon;
grant execute on function public.admin_reveal_cnic(uuid) to authenticated;

-- ===================== 20261210000300_profiles_and_provider_verification.sql =====================
-- =============================================================================
-- GharSaathi — Migration 3: seeker/provider profiles, account suspension and
-- the two provider-only verification tracks.
--
-- Three verification tracks are deliberately SEPARATE tables with separate
-- statuses, documents, buckets and admin actions:
--   1. identity_verifications   (migration 2) — CNIC, everyone.
--   2. professional_credentials (here)        — experience/references for house
--      helpers; qualifications + registration for nurses and physiotherapists.
--   3. police_verifications     (here)        — a police character certificate
--      the provider obtained themselves. GharSaathi staff only check the
--      document; this is NOT a police check performed by GharSaathi.
-- =============================================================================

create type public.credential_type as enum (
  'experience_reference',        -- house helpers: previous employer reference
  'nursing_degree',              -- e.g. BSN / diploma in nursing
  'nursing_registration',        -- e.g. PNMC registration
  'physiotherapy_degree',        -- e.g. DPT
  'physiotherapy_registration',  -- provincial / council registration where applicable
  'other_certificate'
);

create type public.provider_gender as enum ('female', 'male', 'other');

-- -----------------------------------------------------------------------------
-- Account suspension (admin-controlled; not in the column UPDATE grant).
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column suspended_at      timestamptz,
  add column suspension_reason text check (char_length(suspension_reason) <= 500);

-- -----------------------------------------------------------------------------
-- Generic helpers
-- -----------------------------------------------------------------------------
create function private.user_has_any_role(p_user_id uuid, p_roles public.app_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles where user_id = p_user_id and role = any (p_roles)
  );
$$;

create function private.is_active_account(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = p_user_id and suspended_at is null);
$$;

revoke all on function private.user_has_any_role(uuid, public.app_role[]) from public;
revoke all on function private.is_active_account(uuid) from public;
grant execute on function private.user_has_any_role(uuid, public.app_role[]) to authenticated;
grant execute on function private.is_active_account(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Seeker (customer) profile — household context. Private to the owner, admins
-- and (from migration 5) providers with a confirmed booking.
-- -----------------------------------------------------------------------------
create table public.seeker_profiles (
  user_id             uuid primary key references auth.users (id) on delete cascade,
  household_size      smallint check (household_size between 1 and 30),
  has_elderly         boolean not null default false,
  has_children        boolean not null default false,
  has_pets            boolean not null default false,
  care_notes          text check (char_length(care_notes) <= 1000),
  preferred_languages text[] not null default '{}' check (cardinality(preferred_languages) <= 10),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create trigger seeker_profiles_set_updated_at
  before update on public.seeker_profiles
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Provider profile — the public marketplace card (only once listed AND
-- identity-verified AND not suspended).
-- -----------------------------------------------------------------------------
create table public.provider_profiles (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  headline          text not null default '' check (char_length(headline) <= 120),
  bio               text check (char_length(bio) <= 2000),
  years_experience  smallint not null default 0 check (years_experience between 0 and 60),
  languages         text[] not null default '{}' check (cardinality(languages) <= 10),
  gender            public.provider_gender,
  accepts_live_in   boolean not null default false,
  accepts_permanent boolean not null default false,
  is_listed         boolean not null default false,
  listed_at         timestamptz,
  -- Maintained by triggers (reviews migration); never client-writable.
  rating_avg        numeric(3, 2) not null default 0 check (rating_avg between 0 and 5),
  rating_count      integer not null default 0 check (rating_count >= 0),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index provider_profiles_listed_idx on public.provider_profiles (is_listed) where is_listed;

create trigger provider_profiles_set_updated_at
  before update on public.provider_profiles
  for each row execute function private.set_updated_at();

-- A provider can only switch listing ON when identity-verified and active.
create function private.guard_provider_listing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_listed and (tg_op = 'INSERT' or not old.is_listed) then
    if not private.is_identity_verified(new.user_id) then
      raise exception 'Identity verification is required before listing your profile'
        using errcode = 'GS001';
    end if;
    if not private.is_active_account(new.user_id) then
      raise exception 'Suspended accounts cannot be listed' using errcode = '42501';
    end if;
    new.listed_at := now();
  elsif not new.is_listed then
    new.listed_at := null;
  end if;
  return new;
end;
$$;

create trigger provider_profiles_guard_listing
  before insert or update of is_listed on public.provider_profiles
  for each row execute function private.guard_provider_listing();

-- Public visibility of a provider: listed, identity-verified, active, and still
-- holding a provider role.
create function private.is_provider_public(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.provider_profiles pp
    join public.profiles p on p.id = pp.user_id
    where pp.user_id = p_user_id
      and pp.is_listed
      and p.suspended_at is null
      and private.is_identity_verified(p_user_id)
      and private.user_has_any_role(p_user_id, array['house_helper', 'nurse', 'physiotherapist']::public.app_role[])
  );
$$;

-- anon needs to evaluate this one helper inside public read policies.
grant usage on schema private to anon;
revoke all on function private.is_provider_public(uuid) from public;
grant execute on function private.is_provider_public(uuid) to anon, authenticated;

-- Profiles of public providers are visible to everyone (display-safe columns
-- only: name, avatar, city/area — nothing private lives in `profiles`).
create policy "profiles: public providers readable" on public.profiles
  for select to anon, authenticated
  using (private.is_provider_public(id));
grant select on public.profiles to anon;

-- -----------------------------------------------------------------------------
-- Create the matching profile row whenever a role is granted.
-- -----------------------------------------------------------------------------
create function private.handle_new_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role = 'customer' then
    insert into public.seeker_profiles (user_id) values (new.user_id) on conflict do nothing;
  elsif new.role in ('house_helper', 'nurse', 'physiotherapist') then
    insert into public.provider_profiles (user_id) values (new.user_id) on conflict do nothing;
  end if;
  return new;
end;
$$;

create trigger user_roles_create_profile
  after insert on public.user_roles
  for each row execute function private.handle_new_role();

-- Backfill for users created before this migration (insert-only, no overwrite).
insert into public.seeker_profiles (user_id)
  select user_id from public.user_roles where role = 'customer'
  on conflict do nothing;
insert into public.provider_profiles (user_id)
  select distinct user_id from public.user_roles where role in ('house_helper', 'nurse', 'physiotherapist')
  on conflict do nothing;

-- -----------------------------------------------------------------------------
-- RLS: seeker_profiles / provider_profiles
-- -----------------------------------------------------------------------------
alter table public.seeker_profiles   enable row level security;
alter table public.provider_profiles enable row level security;

create policy "seeker_profiles: owner or admin read" on public.seeker_profiles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "seeker_profiles: owner update" on public.seeker_profiles
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "provider_profiles: public read" on public.provider_profiles
  for select to anon, authenticated
  using (private.is_provider_public(user_id));
create policy "provider_profiles: owner or admin read" on public.provider_profiles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "provider_profiles: owner update" on public.provider_profiles
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.seeker_profiles from anon;
revoke insert, update, delete, truncate on public.seeker_profiles, public.provider_profiles from anon, authenticated;
grant select on public.provider_profiles to anon;
grant update (household_size, has_elderly, has_children, has_pets, care_notes, preferred_languages)
  on public.seeker_profiles to authenticated;
grant update (headline, bio, years_experience, languages, gender, accepts_live_in, accepts_permanent, is_listed)
  on public.provider_profiles to authenticated;

-- -----------------------------------------------------------------------------
-- Private document buckets for the two provider tracks + a public avatar bucket.
-- Path convention everywhere: {user_id}/{random}.{ext}
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('professional-documents', 'professional-documents', false, 5242880,
   array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('police-documents', 'police-documents', false, 5242880,
   array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('avatars', 'avatars', true, 2097152,
   array['image/jpeg', 'image/png', 'image/webp']);

-- -----------------------------------------------------------------------------
-- Professional credentials (one row per document / reference).
-- -----------------------------------------------------------------------------
create table public.professional_credentials (
  id                     uuid primary key default gen_random_uuid(),
  provider_id            uuid not null references auth.users (id) on delete cascade,
  credential_type        public.credential_type not null,
  title                  text not null check (char_length(title) between 2 and 150),
  issuing_body           text check (char_length(issuing_body) <= 150),
  registration_number    text check (char_length(registration_number) <= 60),
  issued_on              date,
  expires_on             date,
  reference_name         text check (char_length(reference_name) between 2 and 100),
  reference_phone        text check (reference_phone ~ '^\+923[0-9]{9}$'),
  reference_relationship text check (char_length(reference_relationship) <= 100),
  experience_years       smallint check (experience_years between 0 and 60),
  document_path          text,
  status                 public.verification_status not null default 'pending',
  submitted_at           timestamptz not null default now(),
  reviewed_by            uuid references auth.users (id) on delete set null,
  reviewed_at            timestamptz,
  review_note            text check (char_length(review_note) <= 1000),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check (expires_on is null or issued_on is null or expires_on > issued_on),
  -- A reference needs a contactable person; formal credentials need a document.
  check (credential_type <> 'experience_reference' or (reference_name is not null and reference_phone is not null)),
  check (credential_type = 'experience_reference' or document_path is not null),
  check (credential_type not in ('nursing_registration', 'physiotherapy_registration')
         or (registration_number is not null and issuing_body is not null))
);
create index professional_credentials_provider_idx on public.professional_credentials (provider_id);
create index professional_credentials_review_idx on public.professional_credentials (status, submitted_at);

create trigger professional_credentials_set_updated_at
  before update on public.professional_credentials
  for each row execute function private.set_updated_at();

create function private.has_verified_credential(p_user_id uuid, p_types public.credential_type[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.professional_credentials
    where provider_id = p_user_id
      and credential_type = any (p_types)
      and status = 'verified'
      and (expires_on is null or expires_on >= (now() at time zone 'Asia/Karachi')::date)
  );
$$;
revoke all on function private.has_verified_credential(uuid, public.credential_type[]) from public;
grant execute on function private.has_verified_credential(uuid, public.credential_type[]) to anon, authenticated;

-- Which provider role may submit which credential type.
create function private.credential_allowed_for(p_user_id uuid, p_type public.credential_type)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_type in ('nursing_degree', 'nursing_registration')
      then private.user_has_any_role(p_user_id, array['nurse']::public.app_role[])
    when p_type in ('physiotherapy_degree', 'physiotherapy_registration')
      then private.user_has_any_role(p_user_id, array['physiotherapist']::public.app_role[])
    else private.user_has_any_role(p_user_id, array['house_helper', 'nurse', 'physiotherapist']::public.app_role[])
  end;
$$;
revoke all on function private.credential_allowed_for(uuid, public.credential_type) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Police character certificate (one current record per provider).
-- -----------------------------------------------------------------------------
create table public.police_verifications (
  provider_id        uuid primary key references auth.users (id) on delete cascade,
  certificate_number text not null check (char_length(certificate_number) between 3 and 60),
  issuing_authority  text not null check (char_length(issuing_authority) between 2 and 150),
  issuing_district   text not null check (char_length(issuing_district) between 2 and 80),
  issued_on          date not null,
  document_path      text not null,
  status             public.verification_status not null default 'pending',
  submission_count   integer not null default 1,
  submitted_at       timestamptz not null default now(),
  reviewed_by        uuid references auth.users (id) on delete set null,
  reviewed_at        timestamptz,
  review_note        text check (char_length(review_note) <= 1000),
  updated_at         timestamptz not null default now()
);
create index police_verifications_review_idx on public.police_verifications (status, submitted_at);

create trigger police_verifications_set_updated_at
  before update on public.police_verifications
  for each row execute function private.set_updated_at();

-- True when a stored file is referenced by any verification record (so the
-- owner must not delete it — it is review evidence).
create function private.is_document_referenced(p_bucket text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_bucket
    when 'professional-documents' then exists (
      select 1 from public.professional_credentials where document_path = p_name)
    when 'police-documents' then exists (
      select 1 from public.police_verifications where document_path = p_name)
    else false
  end;
$$;

revoke all on function private.is_document_referenced(text, text) from public;
grant execute on function private.is_document_referenced(text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RLS: credentials / police
-- -----------------------------------------------------------------------------
alter table public.professional_credentials enable row level security;
alter table public.police_verifications     enable row level security;

create policy "professional_credentials: owner or admin read" on public.professional_credentials
  for select to authenticated
  using (provider_id = (select auth.uid()) or (select private.is_admin()));
-- Owners may withdraw a credential that is not verified.
create policy "professional_credentials: owner withdraw unverified" on public.professional_credentials
  for delete to authenticated
  using (provider_id = (select auth.uid()) and status <> 'verified');

create policy "police_verifications: owner or admin read" on public.police_verifications
  for select to authenticated
  using (provider_id = (select auth.uid()) or (select private.is_admin()));

revoke all on public.professional_credentials, public.police_verifications from anon;
revoke insert, update, truncate on public.professional_credentials, public.police_verifications from authenticated;
revoke delete on public.police_verifications from authenticated;

-- -----------------------------------------------------------------------------
-- Storage policies for the two private provider buckets.
-- -----------------------------------------------------------------------------
create policy "provider-documents: owner upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('professional-documents', 'police-documents')
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and private.user_has_any_role((select auth.uid()), array['house_helper', 'nurse', 'physiotherapist']::public.app_role[])
  );

create policy "provider-documents: owner or admin read" on storage.objects
  for select to authenticated
  using (
    bucket_id in ('professional-documents', 'police-documents')
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin()))
  );

create policy "provider-documents: owner delete unreferenced" on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('professional-documents', 'police-documents')
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not private.is_document_referenced(bucket_id, name)
  );

-- Avatars: public bucket (served by URL); owners manage their own folder.
create policy "avatars: owner upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: owner update" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- -----------------------------------------------------------------------------
-- Shared check: a document path is in the caller's folder and was uploaded.
-- -----------------------------------------------------------------------------
create function private.assert_own_upload(p_bucket text, p_path text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_path is null or split_part(p_path, '/', 1) <> (select auth.uid())::text then
    raise exception 'Document path must be inside your own folder' using errcode = '42501';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = p_bucket and name = p_path) then
    raise exception 'Document % has not been uploaded', p_path using errcode = '22023';
  end if;
end;
$$;
revoke all on function private.assert_own_upload(text, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- RPC: submit a professional credential.
-- -----------------------------------------------------------------------------
create function public.submit_professional_credential(
  p_credential_type        public.credential_type,
  p_title                  text,
  p_issuing_body           text default null,
  p_registration_number    text default null,
  p_issued_on              date default null,
  p_expires_on             date default null,
  p_reference_name         text default null,
  p_reference_phone        text default null,
  p_reference_relationship text default null,
  p_experience_years       smallint default null,
  p_document_path          text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not private.is_active_account(v_uid) then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;
  if not private.credential_allowed_for(v_uid, p_credential_type) then
    raise exception 'Your role cannot submit a % credential', p_credential_type using errcode = '42501';
  end if;
  if p_issued_on is not null and p_issued_on > (now() at time zone 'Asia/Karachi')::date then
    raise exception 'Issue date cannot be in the future' using errcode = '22023';
  end if;
  if p_document_path is not null then
    perform private.assert_own_upload('professional-documents', p_document_path);
  end if;

  insert into public.professional_credentials (
    provider_id, credential_type, title, issuing_body, registration_number, issued_on, expires_on,
    reference_name, reference_phone, reference_relationship, experience_years, document_path
  ) values (
    v_uid, p_credential_type, trim(p_title), nullif(trim(p_issuing_body), ''), nullif(trim(p_registration_number), ''),
    p_issued_on, p_expires_on, nullif(trim(p_reference_name), ''), p_reference_phone,
    nullif(trim(p_reference_relationship), ''), p_experience_years, p_document_path
  )
  returning id into v_id;

  return v_id;
end;
$$;
revoke all on function public.submit_professional_credential(public.credential_type, text, text, text, date, date, text, text, text, smallint, text) from public, anon;
grant execute on function public.submit_professional_credential(public.credential_type, text, text, text, date, date, text, text, text, smallint, text) to authenticated;

-- RPC: admin decides on a credential. Pending → any decision; verified →
-- rejected/resubmission_required (revocation). Audited.
create function public.admin_review_credential(
  p_credential_id uuid,
  p_decision public.verification_status,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.professional_credentials;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_decision not in ('verified', 'rejected', 'resubmission_required') then
    raise exception 'Invalid decision %', p_decision using errcode = '22023';
  end if;
  if p_decision <> 'verified' and (p_note is null or char_length(trim(p_note)) < 5) then
    raise exception 'A reason is required when rejecting or requesting resubmission' using errcode = '22023';
  end if;

  select * into v_row from public.professional_credentials where id = p_credential_id for update;
  if v_row.id is null then
    raise exception 'Credential not found' using errcode = 'P0002';
  end if;
  if v_row.provider_id = (select auth.uid()) then
    raise exception 'Admins cannot review their own credentials' using errcode = '42501';
  end if;
  if not (v_row.status = 'pending' or (v_row.status = 'verified' and p_decision <> 'verified')) then
    raise exception 'Credential cannot move from % to %', v_row.status, p_decision using errcode = '55000';
  end if;

  update public.professional_credentials
  set status = p_decision, reviewed_by = (select auth.uid()), reviewed_at = now(),
      review_note = nullif(trim(p_note), '')
  where id = p_credential_id;

  perform private.log_admin_action(
    'credential.review', 'professional_credentials', p_credential_id::text,
    jsonb_build_object('status', v_row.status, 'type', v_row.credential_type),
    jsonb_build_object('status', p_decision, 'type', v_row.credential_type),
    nullif(trim(p_note), '')
  );
end;
$$;
revoke all on function public.admin_review_credential(uuid, public.verification_status, text) from public, anon;
grant execute on function public.admin_review_credential(uuid, public.verification_status, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: submit (or resubmit) a police character certificate.
-- -----------------------------------------------------------------------------
create function public.submit_police_verification(
  p_certificate_number text,
  p_issuing_authority  text,
  p_issuing_district   text,
  p_issued_on          date,
  p_document_path      text
)
returns public.verification_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_current public.verification_status;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not private.user_has_any_role(v_uid, array['house_helper', 'nurse', 'physiotherapist']::public.app_role[]) then
    raise exception 'Only providers submit police certificates' using errcode = '42501';
  end if;
  if not private.is_active_account(v_uid) then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;
  if p_issued_on is null or p_issued_on > (now() at time zone 'Asia/Karachi')::date then
    raise exception 'Issue date is required and cannot be in the future' using errcode = '22023';
  end if;

  select status into v_current from public.police_verifications where provider_id = v_uid;
  if v_current in ('pending', 'verified') then
    raise exception 'Police verification is already %', v_current using errcode = '55000';
  end if;

  perform private.assert_own_upload('police-documents', p_document_path);

  insert into public.police_verifications as pv (
    provider_id, certificate_number, issuing_authority, issuing_district, issued_on, document_path
  ) values (
    v_uid, trim(p_certificate_number), trim(p_issuing_authority), trim(p_issuing_district), p_issued_on, p_document_path
  )
  on conflict (provider_id) do update set
    certificate_number = excluded.certificate_number,
    issuing_authority  = excluded.issuing_authority,
    issuing_district   = excluded.issuing_district,
    issued_on          = excluded.issued_on,
    document_path      = excluded.document_path,
    status             = 'pending',
    submission_count   = pv.submission_count + 1,
    submitted_at       = now(),
    reviewed_by        = null,
    reviewed_at        = null,
    review_note        = null;

  return 'pending';
end;
$$;
revoke all on function public.submit_police_verification(text, text, text, date, text) from public, anon;
grant execute on function public.submit_police_verification(text, text, text, date, text) to authenticated;

create function public.admin_review_police_verification(
  p_provider_id uuid,
  p_decision public.verification_status,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.verification_status;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_provider_id = (select auth.uid()) then
    raise exception 'Admins cannot review their own police verification' using errcode = '42501';
  end if;
  if p_decision not in ('verified', 'rejected', 'resubmission_required') then
    raise exception 'Invalid decision %', p_decision using errcode = '22023';
  end if;
  if p_decision <> 'verified' and (p_note is null or char_length(trim(p_note)) < 5) then
    raise exception 'A reason is required when rejecting or requesting resubmission' using errcode = '22023';
  end if;

  select status into v_before from public.police_verifications where provider_id = p_provider_id for update;
  if v_before is null then
    raise exception 'No police verification submission for this provider' using errcode = 'P0002';
  end if;
  if not (v_before = 'pending' or (v_before = 'verified' and p_decision <> 'verified')) then
    raise exception 'Police verification cannot move from % to %', v_before, p_decision using errcode = '55000';
  end if;

  update public.police_verifications
  set status = p_decision, reviewed_by = (select auth.uid()), reviewed_at = now(),
      review_note = nullif(trim(p_note), '')
  where provider_id = p_provider_id;

  perform private.log_admin_action(
    'police.review', 'police_verifications', p_provider_id::text,
    jsonb_build_object('status', v_before), jsonb_build_object('status', p_decision),
    nullif(trim(p_note), '')
  );
end;
$$;
revoke all on function public.admin_review_police_verification(uuid, public.verification_status, text) from public, anon;
grant execute on function public.admin_review_police_verification(uuid, public.verification_status, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: admin suspends / reinstates an account. Audited.
-- -----------------------------------------------------------------------------
create function public.admin_set_suspended(p_user_id uuid, p_suspend boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_user_id = (select auth.uid()) then
    raise exception 'Admins cannot suspend themselves' using errcode = '42501';
  end if;
  if p_reason is null or char_length(trim(p_reason)) < 5 then
    raise exception 'A reason is required' using errcode = '22023';
  end if;

  update public.profiles
  set suspended_at = case when p_suspend then now() else null end,
      suspension_reason = case when p_suspend then trim(p_reason) else null end
  where id = p_user_id;
  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  perform private.log_admin_action(
    case when p_suspend then 'user.suspend' else 'user.reinstate' end,
    'profiles', p_user_id::text, null, jsonb_build_object('suspended', p_suspend), trim(p_reason)
  );
end;
$$;
revoke all on function public.admin_set_suspended(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_suspended(uuid, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Public trust badges for a listed provider (booleans only — no documents,
-- numbers or dates leak).
-- -----------------------------------------------------------------------------
create function public.get_provider_badges(p_provider_id uuid)
returns table (
  identity_verified boolean,
  police_verified boolean,
  verified_credentials public.credential_type[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    private.is_identity_verified(p_provider_id),
    exists (select 1 from public.police_verifications
            where provider_id = p_provider_id and status = 'verified'),
    coalesce((
      select array_agg(distinct credential_type order by credential_type)
      from public.professional_credentials
      where provider_id = p_provider_id and status = 'verified'
        and (expires_on is null or expires_on >= (now() at time zone 'Asia/Karachi')::date)
    ), '{}')
  where private.is_provider_public(p_provider_id)
     or p_provider_id = (select auth.uid());
$$;
revoke all on function public.get_provider_badges(uuid) from public;
grant execute on function public.get_provider_badges(uuid) to anon, authenticated;

-- Record these migrations in Supabase's migration history.
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261210000100', 'foundation'),
  ('20261210000200', 'identity_verification'),
  ('20261210000300', 'profiles_and_provider_verification')
on conflict (version) do nothing;
