-- =============================================================================
-- GharSaathi — Migration 4: service catalogue, provider services and pricing,
-- weekly availability, date-specific time off, favourites.
--
-- Listing gate (enforced in the database, not only the UI):
--   a provider service is publicly visible / can be activated only if
--     * the provider's identity is verified and the account is active,
--     * the provider holds a role allowed for the category, and
--     * for healthcare categories, the provider has a VERIFIED, unexpired
--       professional credential of a required type.
--
-- Times in `availability` are local Asia/Karachi wall-clock times.
-- =============================================================================

create type public.pricing_unit as enum ('hourly', 'daily', 'monthly', 'per_session', 'fixed');

-- one_time   : a single appointment (hourly / daily / per-session / fixed price)
-- part_time  : recurring employment, a few hours on agreed days (monthly salary)
-- permanent  : full-time employment, not living in (monthly salary)
-- live_in    : full-time employment living at the customer's home (monthly salary)
create type public.engagement_type as enum ('one_time', 'part_time', 'permanent', 'live_in');

-- -----------------------------------------------------------------------------
-- Service categories (admin-managed reference data)
-- -----------------------------------------------------------------------------
create table public.service_categories (
  id                   smallint generated always as identity primary key,
  slug                 text not null unique check (slug ~ '^[a-z0-9-]+$'),
  name                 text not null check (char_length(name) between 2 and 60),
  name_ur              text,
  description          text check (char_length(description) <= 500),
  icon                 text check (icon ~ '^[a-z0-9-]+$'),          -- lucide icon name
  allowed_roles        public.app_role[] not null
                         check (cardinality(allowed_roles) > 0 and not ('admin' = any (allowed_roles))),
  is_healthcare        boolean not null default false,
  -- At least ONE verified credential of these types is needed to offer it.
  required_credentials public.credential_type[] not null default '{}',
  is_active            boolean not null default true,
  sort_order           smallint not null default 0,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  check (not is_healthcare or cardinality(required_credentials) > 0)
);

create trigger service_categories_set_updated_at
  before update on public.service_categories
  for each row execute function private.set_updated_at();

insert into public.service_categories
  (slug, name, name_ur, description, icon, allowed_roles, is_healthcare, required_credentials, sort_order)
values
  ('cooking', 'Cooking', 'کھانا پکانا',
   'Home-cooked meals, daily cooking and meal preparation.', 'chef-hat',
   array['house_helper']::public.app_role[], false, '{}', 1),
  ('cleaning', 'Cleaning', 'صفائی',
   'House cleaning, dusting, mopping and kitchen cleaning.', 'sparkles',
   array['house_helper']::public.app_role[], false, '{}', 2),
  ('laundry', 'Laundry', 'کپڑے دھونا',
   'Washing, drying and ironing clothes.', 'shirt',
   array['house_helper']::public.app_role[], false, '{}', 3),
  ('elderly-assistance', 'Elderly assistance', 'بزرگوں کی دیکھ بھال',
   'Non-medical companionship and daily help for elderly family members.', 'hand-heart',
   array['house_helper', 'nurse']::public.app_role[], false, '{}', 4),
  ('nursing', 'Nursing', 'نرسنگ',
   'Home nursing, patient monitoring and other permitted nursing care.', 'stethoscope',
   array['nurse']::public.app_role[], true, array['nursing_registration']::public.credential_type[], 5),
  ('physiotherapy', 'Physiotherapy', 'فزیوتھراپی',
   'Home physiotherapy, mobility assistance and rehabilitation.', 'activity',
   array['physiotherapist']::public.app_role[], true,
   array['physiotherapy_degree', 'physiotherapy_registration']::public.credential_type[], 6)
on conflict (slug) do nothing;

-- Every admin change to the catalogue is audited.
create function private.audit_service_categories()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.log_admin_action(
    'category.' || lower(tg_op), 'service_categories',
    coalesce(new.id, old.id)::text,
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end,
    null
  );
  return coalesce(new, old);
end;
$$;

create trigger service_categories_audit
  after insert or update or delete on public.service_categories
  for each row
  when (auth.uid() is not null)            -- skip migrations / seeds
  execute function private.audit_service_categories();

-- -----------------------------------------------------------------------------
-- Eligibility: may this provider offer this category right now?
-- -----------------------------------------------------------------------------
create function private.can_offer_category(p_provider_id uuid, p_category_id smallint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.service_categories c
    where c.id = p_category_id
      and c.is_active
      and private.user_has_any_role(p_provider_id, c.allowed_roles)
      and private.is_identity_verified(p_provider_id)
      and private.is_active_account(p_provider_id)
      and (
        cardinality(c.required_credentials) = 0
        or private.has_verified_credential(p_provider_id, c.required_credentials)
      )
  );
$$;
revoke all on function private.can_offer_category(uuid, smallint) from public;
grant execute on function private.can_offer_category(uuid, smallint) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Provider services (what a provider offers, at what PKR price)
-- -----------------------------------------------------------------------------
create table public.provider_services (
  id              uuid primary key default gen_random_uuid(),
  provider_id     uuid not null references auth.users (id) on delete cascade,
  category_id     smallint not null references public.service_categories (id) on delete restrict,
  title           text not null check (char_length(title) between 3 and 100),
  description     text check (char_length(description) <= 1000),
  engagement_type public.engagement_type not null default 'one_time',
  pricing_unit    public.pricing_unit not null,
  price_pkr       integer not null check (price_pkr between 1 and 10000000),
  -- Duration of one session / fixed-price job, in minutes.
  session_minutes smallint check (session_minutes between 15 and 720),
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  -- Employment is always priced monthly; one-off jobs never are.
  constraint provider_services_pricing_matches_engagement check (
    (engagement_type = 'one_time' and pricing_unit in ('hourly', 'daily', 'per_session', 'fixed'))
    or (engagement_type in ('part_time', 'permanent', 'live_in') and pricing_unit = 'monthly')
  ),
  constraint provider_services_session_length check (
    pricing_unit not in ('per_session', 'fixed') or session_minutes is not null
  )
);
create index provider_services_provider_idx on public.provider_services (provider_id);
create index provider_services_category_idx on public.provider_services (category_id) where is_active;
create index provider_services_price_idx on public.provider_services (category_id, pricing_unit, price_pkr) where is_active;

create trigger provider_services_set_updated_at
  before update on public.provider_services
  for each row execute function private.set_updated_at();

-- An active service must pass the listing gate at the moment it is saved.
create function private.guard_provider_service()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category public.service_categories;
begin
  if new.is_active and not private.can_offer_category(new.provider_id, new.category_id) then
    select * into v_category from public.service_categories where id = new.category_id;
    if v_category.is_healthcare then
      raise exception 'A verified professional qualification is required before offering %', v_category.name
        using errcode = 'GS002';
    end if;
    raise exception 'You are not eligible to offer this service yet (identity verification and the matching provider role are required)'
      using errcode = 'GS002';
  end if;
  return new;
end;
$$;

create trigger provider_services_guard
  before insert or update on public.provider_services
  for each row execute function private.guard_provider_service();

-- -----------------------------------------------------------------------------
-- Weekly availability (recurring, local Asia/Karachi time). 0 = Sunday.
-- -----------------------------------------------------------------------------
create table public.availability (
  id          uuid primary key default gen_random_uuid(),
  provider_id uuid not null references auth.users (id) on delete cascade,
  weekday     smallint not null check (weekday between 0 and 6),
  start_time  time not null,
  end_time    time not null,
  created_at  timestamptz not null default now(),
  check (end_time > start_time),
  -- Windows of one provider on one weekday may not overlap.
  constraint availability_no_overlap exclude using gist (
    provider_id with =,
    weekday with =,
    int4range(extract(epoch from start_time)::integer, extract(epoch from end_time)::integer) with &&
  )
);
create index availability_provider_idx on public.availability (provider_id, weekday);

-- -----------------------------------------------------------------------------
-- Date-specific time off (absolute timestamps)
-- -----------------------------------------------------------------------------
create table public.time_off (
  id          uuid primary key default gen_random_uuid(),
  provider_id uuid not null references auth.users (id) on delete cascade,
  starts_at   timestamptz not null,
  ends_at     timestamptz not null,
  reason      text check (char_length(reason) <= 200),
  period      tstzrange generated always as (tstzrange(starts_at, ends_at, '[)')) stored,
  created_at  timestamptz not null default now(),
  check (ends_at > starts_at),
  check (ends_at - starts_at <= interval '366 days'),
  constraint time_off_no_overlap exclude using gist (provider_id with =, period with &&)
);
create index time_off_provider_idx on public.time_off (provider_id, starts_at);

-- -----------------------------------------------------------------------------
-- Favourites
-- -----------------------------------------------------------------------------
create table public.favourites (
  user_id     uuid not null references auth.users (id) on delete cascade,
  provider_id uuid not null references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now(),
  primary key (user_id, provider_id),
  check (user_id <> provider_id)
);
create index favourites_provider_idx on public.favourites (provider_id);

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.service_categories enable row level security;
alter table public.provider_services  enable row level security;
alter table public.availability       enable row level security;
alter table public.time_off           enable row level security;
alter table public.favourites         enable row level security;

-- Categories: public read of active rows; admin manages (and sees inactive).
create policy "service_categories: public read" on public.service_categories
  for select to anon, authenticated using (is_active);
create policy "service_categories: admin write" on public.service_categories
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));

-- Services: public sees services that pass the gate right now.
create policy "provider_services: public read" on public.provider_services
  for select to anon, authenticated
  using (
    is_active
    and private.is_provider_public(provider_id)
    and private.can_offer_category(provider_id, category_id)
  );
create policy "provider_services: owner or admin read" on public.provider_services
  for select to authenticated
  using (provider_id = (select auth.uid()) or (select private.is_admin()));
create policy "provider_services: owner insert" on public.provider_services
  for insert to authenticated with check (provider_id = (select auth.uid()));
create policy "provider_services: owner update" on public.provider_services
  for update to authenticated
  using (provider_id = (select auth.uid())) with check (provider_id = (select auth.uid()));
create policy "provider_services: owner delete" on public.provider_services
  for delete to authenticated using (provider_id = (select auth.uid()));

-- Availability: public for public providers; owner manages.
create policy "availability: public read" on public.availability
  for select to anon, authenticated using (private.is_provider_public(provider_id));
create policy "availability: owner or admin read" on public.availability
  for select to authenticated
  using (provider_id = (select auth.uid()) or (select private.is_admin()));
create policy "availability: owner insert" on public.availability
  for insert to authenticated
  with check (
    provider_id = (select auth.uid())
    and private.user_has_any_role((select auth.uid()), array['house_helper', 'nurse', 'physiotherapist']::public.app_role[])
  );
create policy "availability: owner update" on public.availability
  for update to authenticated
  using (provider_id = (select auth.uid())) with check (provider_id = (select auth.uid()));
create policy "availability: owner delete" on public.availability
  for delete to authenticated using (provider_id = (select auth.uid()));

-- Time off: owner and admins only (reasons are private). Customers see busy
-- periods through public.get_provider_busy_periods() (migration 5).
create policy "time_off: owner or admin read" on public.time_off
  for select to authenticated
  using (provider_id = (select auth.uid()) or (select private.is_admin()));
create policy "time_off: owner insert" on public.time_off
  for insert to authenticated
  with check (
    provider_id = (select auth.uid())
    and private.user_has_any_role((select auth.uid()), array['house_helper', 'nurse', 'physiotherapist']::public.app_role[])
  );
create policy "time_off: owner update" on public.time_off
  for update to authenticated
  using (provider_id = (select auth.uid())) with check (provider_id = (select auth.uid()));
create policy "time_off: owner delete" on public.time_off
  for delete to authenticated using (provider_id = (select auth.uid()));

-- Favourites: private to the owner; can only favourite public providers.
create policy "favourites: owner read" on public.favourites
  for select to authenticated using (user_id = (select auth.uid()));
create policy "favourites: owner insert" on public.favourites
  for insert to authenticated
  with check (user_id = (select auth.uid()) and private.is_provider_public(provider_id));
create policy "favourites: owner delete" on public.favourites
  for delete to authenticated using (user_id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- Privileges
-- -----------------------------------------------------------------------------
revoke insert, update, delete, truncate on
  public.service_categories, public.provider_services, public.availability, public.time_off, public.favourites
  from anon;
revoke all on public.time_off, public.favourites from anon;

revoke insert, update, truncate on public.provider_services, public.availability, public.time_off, public.favourites
  from authenticated;
grant insert (provider_id, category_id, title, description, engagement_type, pricing_unit, price_pkr, session_minutes, is_active)
  on public.provider_services to authenticated;
grant update (category_id, title, description, engagement_type, pricing_unit, price_pkr, session_minutes, is_active)
  on public.provider_services to authenticated;
grant insert (provider_id, weekday, start_time, end_time) on public.availability to authenticated;
grant update (weekday, start_time, end_time) on public.availability to authenticated;
grant insert (provider_id, starts_at, ends_at, reason) on public.time_off to authenticated;
grant update (starts_at, ends_at, reason) on public.time_off to authenticated;
grant insert (user_id, provider_id) on public.favourites to authenticated;
