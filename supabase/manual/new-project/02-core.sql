-- GharSaathi NEW PROJECT setup, file 02 of 11. Paste into Dashboard > SQL Editor and click Run (one run).
-- For an EMPTY project only. Run the files in number order. Nothing here deletes data.

create schema if not exists supabase_migrations;
create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);

-- ===================== 20261210000400_services_and_availability.sql =====================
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

-- ===================== 20261210000500_bookings.sql =====================
-- =============================================================================
-- GharSaathi — Migration 5: bookings, employment agreements, payment status,
-- address reveal and database-level overlap prevention.
--
-- * Clients never INSERT/UPDATE bookings directly. Every transition goes
--   through a SECURITY DEFINER RPC that checks who is calling, both parties'
--   identity verification, the listing gate, availability and time off.
-- * Price is copied from the provider's service on the server (never trusted
--   from the client).
-- * Overlap prevention: an EXCLUSION CONSTRAINT makes it impossible for two
--   CONFIRMED calendar-blocking bookings of one provider to overlap, even
--   under concurrent requests. Pending requests may overlap; the first one
--   the provider accepts wins and the others fail with GS004.
-- * Customer addresses are visible to the provider only once the booking is
--   confirmed (or completed). Before that, only the area is shared.
--
-- Custom SQLSTATEs used by the app:
--   GS001 identity verification required   GS002 provider/service not eligible
--   GS003 outside availability / time off   GS004 slot already booked
-- =============================================================================

create type public.booking_status as enum (
  'pending',    -- requested by customer, awaiting provider
  'confirmed',  -- accepted by provider
  'rejected',   -- declined by provider
  'cancelled',  -- cancelled by either party
  'completed',  -- service delivered
  'expired'     -- provider never answered before the start time
);

create type public.payment_status as enum ('unpaid', 'paid', 'disputed');

create table public.bookings (
  id                  uuid primary key default gen_random_uuid(),
  -- NO ACTION: booking history is never silently deleted with an account.
  customer_id         uuid not null references auth.users (id),
  provider_id         uuid not null references auth.users (id),
  service_id          uuid references public.provider_services (id) on delete set null,
  category_id         smallint not null references public.service_categories (id),
  engagement_type     public.engagement_type not null,
  pricing_unit        public.pricing_unit not null,
  unit_price_pkr      integer not null check (unit_price_pkr > 0),
  quantity            numeric(8, 2) not null check (quantity > 0),
  total_price_pkr     integer not null check (total_price_pkr >= 0),
  starts_at           timestamptz not null,
  ends_at             timestamptz,                     -- null = open-ended employment
  during              tstzrange generated always as (tstzrange(starts_at, ends_at, '[)')) stored,
  address_id          uuid not null references public.addresses (id),
  area_id             integer not null references public.areas (id),
  customer_note       text check (char_length(customer_note) <= 1000),
  provider_note       text check (char_length(provider_note) <= 1000),
  status              public.booking_status not null default 'pending',
  responded_at        timestamptz,
  cancelled_at        timestamptz,
  cancelled_by        uuid references auth.users (id),
  cancellation_reason text check (char_length(cancellation_reason) <= 500),
  completed_at        timestamptz,
  payment_status      public.payment_status not null default 'unpaid',
  payment_updated_by  uuid references auth.users (id),
  payment_updated_at  timestamptz,
  dispute_reason      text check (char_length(dispute_reason) <= 1000),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  check (customer_id <> provider_id),
  check (ends_at is null or ends_at > starts_at),
  check (ends_at is not null or engagement_type <> 'one_time'),
  check (status <> 'cancelled' or (cancelled_at is not null and cancelled_by is not null)),
  check (payment_status <> 'disputed' or dispute_reason is not null),
  -- THE concurrency guarantee: confirmed one-off appointments and live-in
  -- employment of the same provider can never overlap.
  constraint bookings_no_overlapping_confirmed exclude using gist (
    provider_id with =,
    during with &&
  ) where (status = 'confirmed' and engagement_type in ('one_time', 'live_in'))
);
create index bookings_customer_idx on public.bookings (customer_id, starts_at desc);
create index bookings_provider_idx on public.bookings (provider_id, starts_at desc);
create index bookings_status_idx on public.bookings (status, starts_at);
create index bookings_address_idx on public.bookings (address_id);
create index bookings_service_idx on public.bookings (service_id);
create index bookings_category_idx on public.bookings (category_id);
create index bookings_area_idx on public.bookings (area_id);

create trigger bookings_set_updated_at
  before update on public.bookings
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Employment agreement details (part-time, permanent, live-in).
-- -----------------------------------------------------------------------------
create table public.employment_details (
  booking_id             uuid primary key references public.bookings (id) on delete cascade,
  start_date             date not null,
  end_date               date,
  working_days           smallint[] not null
                           check (cardinality(working_days) between 1 and 7
                                  and working_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  daily_start_time       time,
  daily_end_time         time,
  monthly_salary_pkr     integer not null check (monthly_salary_pkr > 0),
  accommodation_provided boolean not null default false,
  meals_provided         boolean not null default false,
  duties                 text not null check (char_length(duties) between 5 and 2000),
  trial_period_days      smallint not null default 0 check (trial_period_days between 0 and 90),
  notice_period_days     smallint not null default 7 check (notice_period_days between 0 and 90),
  customer_agreed_at     timestamptz not null default now(),
  provider_agreed_at     timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check (end_date is null or end_date >= start_date),
  check ((daily_start_time is null) = (daily_end_time is null)),
  check (daily_end_time is null or daily_end_time > daily_start_time)
);

create trigger employment_details_set_updated_at
  before update on public.employment_details
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create function private.is_booking_participant(p_booking_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.bookings
    where id = p_booking_id
      and (select auth.uid()) in (customer_id, provider_id)
  );
$$;

-- Address of a confirmed/completed booking is visible to that provider.
create function private.provider_can_see_address(p_address_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.bookings
    where address_id = p_address_id
      and provider_id = (select auth.uid())
      and status in ('confirmed', 'completed')
  );
$$;

-- Do the two users share any booking (any status)?
create function private.shares_booking_with(p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.bookings
    where (customer_id = (select auth.uid()) and provider_id = p_other)
       or (provider_id = (select auth.uid()) and customer_id = p_other)
  );
$$;

-- Provider may read the seeker profile of a customer with a confirmed booking.
create function private.provider_can_see_seeker(p_customer_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.bookings
    where customer_id = p_customer_id
      and provider_id = (select auth.uid())
      and status in ('confirmed', 'completed')
  );
$$;

revoke all on function private.is_booking_participant(uuid) from public;
revoke all on function private.provider_can_see_address(uuid) from public;
revoke all on function private.shares_booking_with(uuid) from public;
revoke all on function private.provider_can_see_seeker(uuid) from public;
grant execute on function private.is_booking_participant(uuid) to authenticated;
grant execute on function private.provider_can_see_address(uuid) to authenticated;
grant execute on function private.shares_booking_with(uuid) to authenticated;
grant execute on function private.provider_can_see_seeker(uuid) to authenticated;

-- Is [p_start, p_end) inside the provider's weekly availability (Asia/Karachi)?
-- Every local day touched by the range needs a window that covers that day's
-- part of the range.
create function private.within_availability(p_provider_id uuid, p_start timestamptz, p_end timestamptz)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_local_start timestamp := p_start at time zone 'Asia/Karachi';
  v_local_end   timestamp := p_end at time zone 'Asia/Karachi';
  v_day date;
  v_from time;
  v_to time;
begin
  for v_day in
    select d::date
    from generate_series(v_local_start::date::timestamp,
                         (v_local_end - interval '1 microsecond')::date::timestamp,
                         interval '1 day') as d
  loop
    v_from := case when v_day = v_local_start::date then v_local_start::time else time '00:00' end;
    v_to   := case when v_day = v_local_end::date then v_local_end::time else time '24:00' end;
    if not exists (
      select 1 from public.availability a
      where a.provider_id = p_provider_id
        and a.weekday = extract(dow from v_day)
        and a.start_time <= v_from
        and a.end_time >= v_to
    ) then
      return false;
    end if;
  end loop;
  return true;
end;
$$;
revoke all on function private.within_availability(uuid, timestamptz, timestamptz) from public, anon, authenticated;

create function private.overlaps_time_off(p_provider_id uuid, p_range tstzrange)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.time_off where provider_id = p_provider_id and period && p_range);
$$;
revoke all on function private.overlaps_time_off(uuid, tstzrange) from public, anon, authenticated;

-- The caller may create bookings: signed in, active, identity-verified.
-- (Booking RPCs below also call private.notify(), defined in migration 6;
-- PL/pgSQL resolves it at call time.)
create function private.assert_can_book(p_customer_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_customer_id is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not private.is_active_account(p_customer_id) then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;
  if not private.is_identity_verified(p_customer_id) then
    raise exception 'Identity verification is required before booking' using errcode = 'GS001';
  end if;
end;
$$;
revoke all on function private.assert_can_book(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- RPC: customer requests a one-time appointment.
-- p_quantity = hours (hourly), days (daily), sessions (per_session), 1 (fixed).
-- -----------------------------------------------------------------------------
create function public.create_booking(
  p_service_id uuid,
  p_starts_at  timestamptz,
  p_quantity   numeric,
  p_address_id uuid,
  p_note       text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_service public.provider_services;
  v_address public.addresses;
  v_ends_at timestamptz;
  v_id uuid;
begin
  perform private.assert_can_book(v_uid);

  select * into v_service from public.provider_services where id = p_service_id;
  if v_service.id is null or not v_service.is_active
     or not private.is_provider_public(v_service.provider_id)
     or not private.can_offer_category(v_service.provider_id, v_service.category_id) then
    raise exception 'This service is not available for booking' using errcode = 'GS002';
  end if;
  if v_service.engagement_type <> 'one_time' then
    raise exception 'Use an employment request for % services', v_service.engagement_type using errcode = '22023';
  end if;
  if v_service.provider_id = v_uid then
    raise exception 'You cannot book your own service' using errcode = '22023';
  end if;

  if p_quantity is null or p_quantity <= 0 then
    raise exception 'Quantity must be positive' using errcode = '22023';
  end if;
  if v_service.pricing_unit = 'fixed' and p_quantity <> 1 then
    raise exception 'Fixed-price services are booked once' using errcode = '22023';
  end if;
  if v_service.pricing_unit in ('per_session', 'daily') and p_quantity <> trunc(p_quantity) then
    raise exception 'Sessions and days must be whole numbers' using errcode = '22023';
  end if;
  if v_service.pricing_unit = 'hourly' and (p_quantity * 2) <> trunc(p_quantity * 2) then
    raise exception 'Hours must be in half-hour steps' using errcode = '22023';
  end if;

  if p_starts_at is null or p_starts_at < now() + interval '30 minutes' then
    raise exception 'Bookings must start at least 30 minutes from now' using errcode = '22023';
  end if;
  v_ends_at := p_starts_at + case v_service.pricing_unit
    when 'hourly'      then make_interval(mins => (p_quantity * 60)::integer)
    when 'daily'       then make_interval(days => p_quantity::integer)
    when 'per_session' then make_interval(mins => (p_quantity * v_service.session_minutes)::integer)
    when 'fixed'       then make_interval(mins => v_service.session_minutes)
  end;
  if v_ends_at - p_starts_at > interval '31 days' then
    raise exception 'A single booking cannot exceed 31 days' using errcode = '22023';
  end if;

  select * into v_address from public.addresses where id = p_address_id and user_id = v_uid;
  if v_address.id is null then
    raise exception 'Address not found' using errcode = '42501';
  end if;

  if not private.within_availability(v_service.provider_id, p_starts_at, v_ends_at) then
    raise exception 'The provider is not available at this time' using errcode = 'GS003';
  end if;
  if private.overlaps_time_off(v_service.provider_id, tstzrange(p_starts_at, v_ends_at, '[)')) then
    raise exception 'The provider is on leave at this time' using errcode = 'GS003';
  end if;
  if exists (
    select 1 from public.bookings
    where provider_id = v_service.provider_id
      and status = 'confirmed'
      and engagement_type in ('one_time', 'live_in')
      and during && tstzrange(p_starts_at, v_ends_at, '[)')
  ) then
    raise exception 'This time slot is already booked' using errcode = 'GS004';
  end if;

  insert into public.bookings (
    customer_id, provider_id, service_id, category_id, engagement_type, pricing_unit,
    unit_price_pkr, quantity, total_price_pkr, starts_at, ends_at, address_id, area_id, customer_note
  ) values (
    v_uid, v_service.provider_id, v_service.id, v_service.category_id, 'one_time', v_service.pricing_unit,
    v_service.price_pkr, p_quantity, round(v_service.price_pkr * p_quantity)::integer,
    p_starts_at, v_ends_at, v_address.id, v_address.area_id, nullif(trim(p_note), '')
  )
  returning id into v_id;

  perform private.notify(v_service.provider_id, 'booking.requested', 'New booking request',
    'You have a new booking request.', '/provider/bookings/' || v_id);
  return v_id;
end;
$$;
revoke all on function public.create_booking(uuid, timestamptz, numeric, uuid, text) from public, anon;
grant execute on function public.create_booking(uuid, timestamptz, numeric, uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: customer requests employment (part-time, permanent or live-in).
-- -----------------------------------------------------------------------------
create function public.create_employment_request(
  p_service_id         uuid,
  p_start_date         date,
  p_end_date           date,
  p_working_days       smallint[],
  p_daily_start_time   time,
  p_daily_end_time     time,
  p_accommodation      boolean,
  p_meals              boolean,
  p_duties             text,
  p_trial_period_days  smallint,
  p_notice_period_days smallint,
  p_address_id         uuid,
  p_note               text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_service public.provider_services;
  v_address public.addresses;
  v_starts_at timestamptz;
  v_ends_at timestamptz;
  v_id uuid;
begin
  perform private.assert_can_book(v_uid);

  select * into v_service from public.provider_services where id = p_service_id;
  if v_service.id is null or not v_service.is_active
     or not private.is_provider_public(v_service.provider_id)
     or not private.can_offer_category(v_service.provider_id, v_service.category_id) then
    raise exception 'This service is not available for booking' using errcode = 'GS002';
  end if;
  if v_service.engagement_type = 'one_time' then
    raise exception 'Use a normal booking for one-time services' using errcode = '22023';
  end if;
  if v_service.provider_id = v_uid then
    raise exception 'You cannot hire yourself' using errcode = '22023';
  end if;
  if p_start_date is null or p_start_date <= (now() at time zone 'Asia/Karachi')::date then
    raise exception 'Employment must start on a future date' using errcode = '22023';
  end if;
  if v_service.engagement_type = 'live_in' then
    if p_accommodation is distinct from true then
      raise exception 'Live-in employment requires accommodation' using errcode = '22023';
    end if;
  elsif p_daily_start_time is null or p_daily_end_time is null then
    raise exception 'Daily working hours are required' using errcode = '22023';
  end if;

  select * into v_address from public.addresses where id = p_address_id and user_id = v_uid;
  if v_address.id is null then
    raise exception 'Address not found' using errcode = '42501';
  end if;

  v_starts_at := p_start_date::timestamp at time zone 'Asia/Karachi';
  v_ends_at := case when p_end_date is null then null
                    else (p_end_date + 1)::timestamp at time zone 'Asia/Karachi' end;

  if v_service.engagement_type = 'live_in' and exists (
    select 1 from public.bookings
    where provider_id = v_service.provider_id and status = 'confirmed'
      and engagement_type in ('one_time', 'live_in')
      and during && tstzrange(v_starts_at, v_ends_at, '[)')
  ) then
    raise exception 'The provider is already booked during this period' using errcode = 'GS004';
  end if;

  insert into public.bookings (
    customer_id, provider_id, service_id, category_id, engagement_type, pricing_unit,
    unit_price_pkr, quantity, total_price_pkr, starts_at, ends_at, address_id, area_id, customer_note
  ) values (
    v_uid, v_service.provider_id, v_service.id, v_service.category_id, v_service.engagement_type, 'monthly',
    v_service.price_pkr, 1, v_service.price_pkr, v_starts_at, v_ends_at, v_address.id, v_address.area_id,
    nullif(trim(p_note), '')
  )
  returning id into v_id;

  insert into public.employment_details (
    booking_id, start_date, end_date, working_days, daily_start_time, daily_end_time, monthly_salary_pkr,
    accommodation_provided, meals_provided, duties, trial_period_days, notice_period_days
  ) values (
    v_id, p_start_date, p_end_date, p_working_days, p_daily_start_time, p_daily_end_time, v_service.price_pkr,
    coalesce(p_accommodation, false), coalesce(p_meals, false), trim(p_duties),
    coalesce(p_trial_period_days, 0), coalesce(p_notice_period_days, 7)
  );

  perform private.notify(v_service.provider_id, 'booking.requested', 'New employment request',
    'A family wants to hire you.', '/provider/bookings/' || v_id);
  return v_id;
end;
$$;
revoke all on function public.create_employment_request(uuid, date, date, smallint[], time, time, boolean, boolean, text, smallint, smallint, uuid, text) from public, anon;
grant execute on function public.create_employment_request(uuid, date, date, smallint[], time, time, boolean, boolean, text, smallint, smallint, uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: provider accepts or rejects a pending request.
-- -----------------------------------------------------------------------------
create function public.respond_to_booking(p_booking_id uuid, p_accept boolean, p_note text default null)
returns public.booking_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_b public.bookings;
  v_new public.booking_status;
begin
  select * into v_b from public.bookings where id = p_booking_id for update;
  if v_b.id is null or v_b.provider_id is distinct from v_uid then
    raise exception 'Booking not found' using errcode = '42501';
  end if;
  if v_b.status <> 'pending' then
    raise exception 'Only pending requests can be answered (current: %)', v_b.status using errcode = '55000';
  end if;
  if v_b.starts_at <= now() then
    -- Too late to answer: record the expiry (no exception, so it is kept).
    update public.bookings set status = 'expired' where id = p_booking_id;
    return 'expired';
  end if;

  if p_accept then
    -- Both sides must be verified at the moment of confirmation.
    if not private.is_identity_verified(v_uid) or not private.is_active_account(v_uid) then
      raise exception 'Identity verification is required before accepting bookings' using errcode = 'GS001';
    end if;
    if not private.is_identity_verified(v_b.customer_id) or not private.is_active_account(v_b.customer_id) then
      raise exception 'The customer is no longer verified' using errcode = 'GS001';
    end if;
    if not private.can_offer_category(v_uid, v_b.category_id) then
      raise exception 'You are no longer eligible to provide this service' using errcode = 'GS002';
    end if;
    if v_b.engagement_type in ('one_time', 'live_in')
       and private.overlaps_time_off(v_uid, v_b.during) then
      raise exception 'This booking overlaps your time off' using errcode = 'GS003';
    end if;

    begin
      update public.bookings
      set status = 'confirmed', responded_at = now(), provider_note = nullif(trim(p_note), '')
      where id = p_booking_id;
    exception when exclusion_violation then
      raise exception 'You already have a confirmed booking at this time' using errcode = 'GS004';
    end;
    update public.employment_details set provider_agreed_at = now() where booking_id = p_booking_id;
    v_new := 'confirmed';
    perform private.notify(v_b.customer_id, 'booking.confirmed', 'Booking confirmed',
      'Your booking has been accepted.', '/customer/bookings/' || p_booking_id);
  else
    update public.bookings
    set status = 'rejected', responded_at = now(), provider_note = nullif(trim(p_note), '')
    where id = p_booking_id;
    v_new := 'rejected';
    perform private.notify(v_b.customer_id, 'booking.rejected', 'Booking declined',
      'The provider could not accept your request.', '/customer/bookings/' || p_booking_id);
  end if;
  return v_new;
end;
$$;
revoke all on function public.respond_to_booking(uuid, boolean, text) from public, anon;
grant execute on function public.respond_to_booking(uuid, boolean, text) to authenticated;

-- RPC: either party cancels a pending or confirmed booking.
create function public.cancel_booking(p_booking_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_b public.bookings;
begin
  select * into v_b from public.bookings where id = p_booking_id for update;
  if v_b.id is null or v_uid not in (v_b.customer_id, v_b.provider_id) then
    raise exception 'Booking not found' using errcode = '42501';
  end if;
  if v_b.status not in ('pending', 'confirmed') then
    raise exception 'This booking cannot be cancelled (current: %)', v_b.status using errcode = '55000';
  end if;
  if v_b.status = 'confirmed' and (p_reason is null or char_length(trim(p_reason)) < 3) then
    raise exception 'Please give a reason for cancelling a confirmed booking' using errcode = '22023';
  end if;

  update public.bookings
  set status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid,
      cancellation_reason = nullif(trim(p_reason), '')
  where id = p_booking_id;

  perform private.notify(
    case when v_uid = v_b.customer_id then v_b.provider_id else v_b.customer_id end,
    'booking.cancelled', 'Booking cancelled', 'A booking was cancelled.',
    case when v_uid = v_b.customer_id then '/provider/bookings/' else '/customer/bookings/' end || p_booking_id);
end;
$$;
revoke all on function public.cancel_booking(uuid, text) from public, anon;
grant execute on function public.cancel_booking(uuid, text) to authenticated;

-- RPC: provider marks a started, confirmed booking as completed.
create function public.complete_booking(p_booking_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_b public.bookings;
begin
  select * into v_b from public.bookings where id = p_booking_id for update;
  if v_b.id is null or v_b.provider_id is distinct from (select auth.uid()) then
    raise exception 'Booking not found' using errcode = '42501';
  end if;
  if v_b.status <> 'confirmed' then
    raise exception 'Only confirmed bookings can be completed' using errcode = '55000';
  end if;
  if v_b.starts_at > now() then
    raise exception 'A booking cannot be completed before it starts' using errcode = '55000';
  end if;

  update public.bookings set status = 'completed', completed_at = now() where id = p_booking_id;
  perform private.notify(v_b.customer_id, 'booking.completed', 'Booking completed',
    'Please leave a review for your provider.', '/customer/bookings/' || p_booking_id);
end;
$$;
revoke all on function public.complete_booking(uuid) from public, anon;
grant execute on function public.complete_booking(uuid) to authenticated;

-- RPC: cash payment status. Participants may mark unpaid → paid, or raise a
-- dispute (unpaid/paid → disputed, reason required). Only admins resolve
-- disputes (see admin_set_payment_status).
create function public.set_booking_payment_status(
  p_booking_id uuid,
  p_status public.payment_status,
  p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_b public.bookings;
begin
  select * into v_b from public.bookings where id = p_booking_id for update;
  if v_b.id is null or v_uid not in (v_b.customer_id, v_b.provider_id) then
    raise exception 'Booking not found' using errcode = '42501';
  end if;
  if v_b.status not in ('confirmed', 'completed') then
    raise exception 'Payment can only be recorded for confirmed or completed bookings' using errcode = '55000';
  end if;

  if p_status = 'paid' and v_b.payment_status = 'unpaid' then
    update public.bookings
    set payment_status = 'paid', payment_updated_by = v_uid, payment_updated_at = now()
    where id = p_booking_id;
  elsif p_status = 'disputed' and v_b.payment_status in ('unpaid', 'paid') then
    if p_reason is null or char_length(trim(p_reason)) < 5 then
      raise exception 'Please describe the payment problem' using errcode = '22023';
    end if;
    update public.bookings
    set payment_status = 'disputed', payment_updated_by = v_uid, payment_updated_at = now(),
        dispute_reason = trim(p_reason)
    where id = p_booking_id;
  else
    raise exception 'Payment status cannot change from % to %', v_b.payment_status, p_status using errcode = '55000';
  end if;
end;
$$;
revoke all on function public.set_booking_payment_status(uuid, public.payment_status, text) from public, anon;
grant execute on function public.set_booking_payment_status(uuid, public.payment_status, text) to authenticated;

create function public.admin_set_payment_status(p_booking_id uuid, p_status public.payment_status, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.payment_status;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_reason is null or char_length(trim(p_reason)) < 5 then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  select payment_status into v_before from public.bookings where id = p_booking_id for update;
  if v_before is null then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;

  update public.bookings
  set payment_status = p_status, payment_updated_by = (select auth.uid()), payment_updated_at = now(),
      dispute_reason = case when p_status = 'disputed' then coalesce(dispute_reason, trim(p_reason)) else dispute_reason end
  where id = p_booking_id;

  perform private.log_admin_action('booking.payment_status', 'bookings', p_booking_id::text,
    jsonb_build_object('payment_status', v_before), jsonb_build_object('payment_status', p_status), trim(p_reason));
end;
$$;
revoke all on function public.admin_set_payment_status(uuid, public.payment_status, text) from public, anon;
grant execute on function public.admin_set_payment_status(uuid, public.payment_status, text) to authenticated;

-- Housekeeping: pending requests whose start time passed become expired.
-- Intended for pg_cron / a scheduled job; not callable by clients.
create function public.expire_stale_bookings()
returns integer
language sql
security definer
set search_path = ''
as $$
  with expired as (
    update public.bookings set status = 'expired'
    where status = 'pending' and starts_at <= now()
    returning 1
  )
  select count(*)::integer from expired;
$$;
revoke all on function public.expire_stale_bookings() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Public: busy periods of a provider (confirmed blocking bookings + time off),
-- without any details. Max 62-day window.
-- -----------------------------------------------------------------------------
create function public.get_provider_busy_periods(p_provider_id uuid, p_from timestamptz, p_to timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_to <= p_from or p_to - p_from > interval '62 days' then
    raise exception 'Window must be positive and at most 62 days' using errcode = '22023';
  end if;
  if not (private.is_provider_public(p_provider_id) or p_provider_id = (select auth.uid())) then
    return;
  end if;

  return query
    select lower(b.during), upper(b.during)
    from public.bookings b
    where b.provider_id = p_provider_id and b.status = 'confirmed'
      and b.engagement_type in ('one_time', 'live_in')
      and b.during && tstzrange(p_from, p_to, '[)')
    union all
    select t.starts_at, t.ends_at
    from public.time_off t
    where t.provider_id = p_provider_id and t.period && tstzrange(p_from, p_to, '[)')
    order by 1;
end;
$$;
revoke all on function public.get_provider_busy_periods(uuid, timestamptz, timestamptz) from public;
grant execute on function public.get_provider_busy_periods(uuid, timestamptz, timestamptz) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.bookings           enable row level security;
alter table public.employment_details enable row level security;

create policy "bookings: participants or admin read" on public.bookings
  for select to authenticated
  using ((select auth.uid()) in (customer_id, provider_id) or (select private.is_admin()));

create policy "employment_details: participants or admin read" on public.employment_details
  for select to authenticated
  using (private.is_booking_participant(booking_id) or (select private.is_admin()));

revoke all on public.bookings, public.employment_details from anon;
revoke insert, update, delete, truncate on public.bookings, public.employment_details from authenticated;

-- Address reveal: the provider sees the customer's address once confirmed.
create policy "addresses: provider of confirmed booking read" on public.addresses
  for select to authenticated
  using (private.provider_can_see_address(id));

-- Booking counterparts can see each other's display profile (name/avatar).
create policy "profiles: booking counterpart read" on public.profiles
  for select to authenticated
  using (private.shares_booking_with(id));

-- Providers see household context of customers with a confirmed booking.
create policy "seeker_profiles: provider of confirmed booking read" on public.seeker_profiles
  for select to authenticated
  using (private.provider_can_see_seeker(user_id));

-- ===================== 20261210000600_messaging_and_notifications.sql =====================
-- =============================================================================
-- GharSaathi — Migration 6: chat (conversations, messages, read receipts) and
-- in-app notifications. Both are published to Supabase Realtime; Realtime
-- respects these RLS policies, so users only receive their own rows.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Notifications
-- -----------------------------------------------------------------------------
create table public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  type       text not null check (type ~ '^[a-z_]+(\.[a-z_]+)*$'),
  title      text not null check (char_length(title) between 1 and 120),
  body       text check (char_length(body) <= 500),
  link       text check (link ~ '^/[^/\\]'),             -- in-app relative links only
  data       jsonb not null default '{}',
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);
create index notifications_unread_idx on public.notifications (user_id) where read_at is null;

-- Internal: create a notification. Not callable by clients.
create function private.notify(p_user_id uuid, p_type text, p_title text, p_body text default null, p_link text default null)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.notifications (user_id, type, title, body, link)
  values (p_user_id, p_type, p_title, p_body, p_link);
$$;
revoke all on function private.notify(uuid, text, text, text, text) from public, anon, authenticated;

alter table public.notifications enable row level security;

create policy "notifications: owner read" on public.notifications
  for select to authenticated using (user_id = (select auth.uid()));
create policy "notifications: owner mark read" on public.notifications
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "notifications: owner delete" on public.notifications
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.notifications from anon;
revoke insert, update, truncate on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;

-- -----------------------------------------------------------------------------
-- Conversations: one per (customer, provider) pair.
-- Read receipts are per side: a message is "read" when its created_at is
-- <= the other participant's *_last_read_at.
-- -----------------------------------------------------------------------------
create table public.conversations (
  id                    uuid primary key default gen_random_uuid(),
  customer_id           uuid not null references auth.users (id) on delete cascade,
  provider_id           uuid not null references auth.users (id) on delete cascade,
  created_at            timestamptz not null default now(),
  last_message_at       timestamptz,
  customer_last_read_at timestamptz,
  provider_last_read_at timestamptz,
  unique (customer_id, provider_id),
  check (customer_id <> provider_id)
);
create index conversations_customer_idx on public.conversations (customer_id, last_message_at desc nulls last);
create index conversations_provider_idx on public.conversations (provider_id, last_message_at desc nulls last);

create table public.messages (
  id              bigint generated always as identity primary key,
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id       uuid not null references auth.users (id) on delete cascade,
  body            text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at      timestamptz not null default now()
);
create index messages_conversation_idx on public.messages (conversation_id, created_at desc);
create index messages_sender_idx on public.messages (sender_id);

create function private.is_conversation_participant(p_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversations
    where id = p_conversation_id and (select auth.uid()) in (customer_id, provider_id)
  );
$$;
revoke all on function private.is_conversation_participant(uuid) from public;
grant execute on function private.is_conversation_participant(uuid) to authenticated;

create function private.shares_conversation_with(p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.conversations
    where (customer_id = (select auth.uid()) and provider_id = p_other)
       or (provider_id = (select auth.uid()) and customer_id = p_other)
  );
$$;
revoke all on function private.shares_conversation_with(uuid) from public;
grant execute on function private.shares_conversation_with(uuid) to authenticated;

-- Keep last_message_at fresh and implicitly mark the sender's side as read.
create function private.after_message_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.conversations c
  set last_message_at = new.created_at,
      customer_last_read_at = case when new.sender_id = c.customer_id then new.created_at else c.customer_last_read_at end,
      provider_last_read_at = case when new.sender_id = c.provider_id then new.created_at else c.provider_last_read_at end
  where c.id = new.conversation_id;
  return new;
end;
$$;

create trigger messages_after_insert
  after insert on public.messages
  for each row execute function private.after_message_insert();

-- -----------------------------------------------------------------------------
-- RPC: open (or fetch) a conversation.
--   * A verified, active user may message any PUBLIC provider (customer side).
--   * A provider may message a customer they share a booking with.
-- -----------------------------------------------------------------------------
create function public.start_conversation(p_other_user_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_customer uuid;
  v_provider uuid;
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if v_uid = p_other_user_id then
    raise exception 'You cannot message yourself' using errcode = '22023';
  end if;
  if not private.is_active_account(v_uid) then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;

  if exists (select 1 from public.bookings where provider_id = v_uid and customer_id = p_other_user_id) then
    v_customer := p_other_user_id; v_provider := v_uid;
  elsif exists (select 1 from public.bookings where customer_id = v_uid and provider_id = p_other_user_id)
        or private.is_provider_public(p_other_user_id) then
    if not private.is_identity_verified(v_uid) then
      raise exception 'Identity verification is required before messaging providers' using errcode = 'GS001';
    end if;
    v_customer := v_uid; v_provider := p_other_user_id;
  else
    raise exception 'You cannot message this user' using errcode = '42501';
  end if;

  insert into public.conversations (customer_id, provider_id)
  values (v_customer, v_provider)
  on conflict (customer_id, provider_id) do nothing;

  select id into v_id from public.conversations where customer_id = v_customer and provider_id = v_provider;
  return v_id;
end;
$$;
revoke all on function public.start_conversation(uuid) from public, anon;
grant execute on function public.start_conversation(uuid) to authenticated;

-- RPC: mark a conversation read up to now (read receipt for the other side).
create function public.mark_conversation_read(p_conversation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  update public.conversations
  set customer_last_read_at = case when customer_id = v_uid then now() else customer_last_read_at end,
      provider_last_read_at = case when provider_id = v_uid then now() else provider_last_read_at end
  where id = p_conversation_id and v_uid in (customer_id, provider_id);
  if not found then
    raise exception 'Conversation not found' using errcode = '42501';
  end if;
end;
$$;
revoke all on function public.mark_conversation_read(uuid) from public, anon;
grant execute on function public.mark_conversation_read(uuid) to authenticated;

-- RPC: unread message count per conversation for the caller.
create function public.get_unread_counts()
returns table (conversation_id uuid, unread integer)
language sql
stable
security definer
set search_path = ''
as $$
  select c.id, count(m.id)::integer
  from public.conversations c
  join public.messages m on m.conversation_id = c.id
  where (select auth.uid()) in (c.customer_id, c.provider_id)
    and m.sender_id <> (select auth.uid())
    and m.created_at > coalesce(
      case when c.customer_id = (select auth.uid()) then c.customer_last_read_at else c.provider_last_read_at end,
      '-infinity'::timestamptz)
  group by c.id;
$$;
revoke all on function public.get_unread_counts() from public, anon;
grant execute on function public.get_unread_counts() to authenticated;

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.conversations enable row level security;
alter table public.messages      enable row level security;

create policy "conversations: participants read" on public.conversations
  for select to authenticated
  using ((select auth.uid()) in (customer_id, provider_id));

-- Admins do NOT read chats by default; reported messages are surfaced through
-- the reports workflow (migration 7).
create policy "messages: participants read" on public.messages
  for select to authenticated
  using (private.is_conversation_participant(conversation_id));
create policy "messages: participants send" on public.messages
  for insert to authenticated
  with check (
    sender_id = (select auth.uid())
    and private.is_conversation_participant(conversation_id)
    and private.is_active_account((select auth.uid()))
  );

revoke all on public.conversations, public.messages from anon;
revoke insert, update, delete, truncate on public.conversations from authenticated;
revoke update, delete, truncate on public.messages from authenticated;
revoke insert on public.messages from authenticated;
grant insert (conversation_id, sender_id, body) on public.messages to authenticated;

-- Conversation counterparts can see each other's display profile.
create policy "profiles: conversation counterpart read" on public.profiles
  for select to authenticated
  using (private.shares_conversation_with(id));

-- -----------------------------------------------------------------------------
-- Realtime
-- -----------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.messages, public.conversations, public.notifications;
  end if;
end;
$$;

-- ===================== 20261210000700_reviews_reports_admin.sql =====================
-- =============================================================================
-- GharSaathi — Migration 7: reviews, reports/complaints and admin statistics.
-- =============================================================================

create type public.report_reason as enum (
  'safety', 'harassment', 'fraud', 'no_show', 'poor_service',
  'inappropriate_content', 'fake_profile', 'payment', 'other'
);
create type public.report_status as enum ('open', 'in_review', 'resolved', 'dismissed');

-- -----------------------------------------------------------------------------
-- Reviews: one per completed booking, written by the customer.
-- -----------------------------------------------------------------------------
create table public.reviews (
  id            uuid primary key default gen_random_uuid(),
  booking_id    uuid not null unique references public.bookings (id),
  customer_id   uuid not null references auth.users (id) on delete cascade,
  provider_id   uuid not null references auth.users (id) on delete cascade,
  rating        smallint not null check (rating between 1 and 5),
  comment       text check (char_length(comment) <= 1000),
  is_hidden     boolean not null default false,
  hidden_reason text check (char_length(hidden_reason) <= 500),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index reviews_provider_idx on public.reviews (provider_id, created_at desc) where not is_hidden;
create index reviews_customer_idx on public.reviews (customer_id);

create trigger reviews_set_updated_at
  before update on public.reviews
  for each row execute function private.set_updated_at();

-- Keep provider_profiles.rating_avg / rating_count in sync (visible reviews only).
create function private.refresh_provider_rating()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_provider uuid := coalesce(new.provider_id, old.provider_id);
begin
  update public.provider_profiles pp
  set rating_avg = coalesce(s.avg_rating, 0),
      rating_count = coalesce(s.cnt, 0)
  from (
    select round(avg(rating)::numeric, 2) as avg_rating, count(*)::integer as cnt
    from public.reviews where provider_id = v_provider and not is_hidden
  ) s
  where pp.user_id = v_provider;
  return null;
end;
$$;

create trigger reviews_refresh_rating
  after insert or update or delete on public.reviews
  for each row execute function private.refresh_provider_rating();

create function public.submit_review(p_booking_id uuid, p_rating smallint, p_comment text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_b public.bookings;
  v_id uuid;
begin
  select * into v_b from public.bookings where id = p_booking_id;
  if v_b.id is null or v_b.customer_id is distinct from (select auth.uid()) then
    raise exception 'Booking not found' using errcode = '42501';
  end if;
  if v_b.status <> 'completed' then
    raise exception 'Only completed bookings can be reviewed' using errcode = '55000';
  end if;
  if exists (select 1 from public.reviews where booking_id = p_booking_id) then
    raise exception 'This booking has already been reviewed' using errcode = '23505';
  end if;

  insert into public.reviews (booking_id, customer_id, provider_id, rating, comment)
  values (p_booking_id, v_b.customer_id, v_b.provider_id, p_rating, nullif(trim(p_comment), ''))
  returning id into v_id;

  perform private.notify(v_b.provider_id, 'review.received', 'New review',
    'A customer reviewed your service.', '/provider/reviews');
  return v_id;
end;
$$;
revoke all on function public.submit_review(uuid, smallint, text) from public, anon;
grant execute on function public.submit_review(uuid, smallint, text) to authenticated;

create function public.admin_set_review_hidden(p_review_id uuid, p_hidden boolean, p_reason text)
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
  update public.reviews
  set is_hidden = p_hidden, hidden_reason = case when p_hidden then trim(p_reason) end
  where id = p_review_id;
  if not found then
    raise exception 'Review not found' using errcode = 'P0002';
  end if;
  perform private.log_admin_action(case when p_hidden then 'review.hide' else 'review.unhide' end,
    'reviews', p_review_id::text, null, jsonb_build_object('is_hidden', p_hidden), trim(p_reason));
end;
$$;
revoke all on function public.admin_set_review_hidden(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_review_hidden(uuid, boolean, text) to authenticated;

alter table public.reviews enable row level security;

create policy "reviews: public read visible" on public.reviews
  for select to anon, authenticated
  using (not is_hidden and private.is_provider_public(provider_id));
create policy "reviews: participants or admin read" on public.reviews
  for select to authenticated
  using ((select auth.uid()) in (customer_id, provider_id) or (select private.is_admin()));

revoke insert, update, delete, truncate on public.reviews from anon, authenticated;

-- -----------------------------------------------------------------------------
-- Reports / complaints
-- -----------------------------------------------------------------------------
create table public.reports (
  id               uuid primary key default gen_random_uuid(),
  reporter_id      uuid not null references auth.users (id) on delete cascade,
  reported_user_id uuid references auth.users (id) on delete set null,
  booking_id       uuid references public.bookings (id) on delete set null,
  message_id       bigint references public.messages (id) on delete set null,
  reason           public.report_reason not null,
  details          text not null check (char_length(details) between 10 and 2000),
  status           public.report_status not null default 'open',
  admin_note       text check (char_length(admin_note) <= 2000),
  handled_by       uuid references auth.users (id) on delete set null,
  handled_at       timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (reported_user_id is not null or booking_id is not null or message_id is not null),
  check (reported_user_id is distinct from reporter_id)
);
create index reports_status_idx on public.reports (status, created_at);
create index reports_reporter_idx on public.reports (reporter_id);
create index reports_reported_user_idx on public.reports (reported_user_id);
create index reports_booking_idx on public.reports (booking_id);
create index reports_message_idx on public.reports (message_id);

create trigger reports_set_updated_at
  before update on public.reports
  for each row execute function private.set_updated_at();

-- A reported message is visible to admins (only reported ones).
create function private.message_is_reported(p_message_id bigint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.reports where message_id = p_message_id);
$$;
revoke all on function private.message_is_reported(bigint) from public;
grant execute on function private.message_is_reported(bigint) to authenticated;

create function private.message_conversation(p_message_id bigint)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select conversation_id from public.messages where id = p_message_id;
$$;
revoke all on function private.message_conversation(bigint) from public;
grant execute on function private.message_conversation(bigint) to authenticated;

create function public.admin_update_report(p_report_id uuid, p_status public.report_status, p_note text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.report_status;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_status in ('resolved', 'dismissed') and (p_note is null or char_length(trim(p_note)) < 5) then
    raise exception 'A note is required to close a report' using errcode = '22023';
  end if;
  select status into v_before from public.reports where id = p_report_id for update;
  if v_before is null then
    raise exception 'Report not found' using errcode = 'P0002';
  end if;

  update public.reports
  set status = p_status, admin_note = coalesce(nullif(trim(p_note), ''), admin_note),
      handled_by = (select auth.uid()), handled_at = now()
  where id = p_report_id;

  perform private.log_admin_action('report.update', 'reports', p_report_id::text,
    jsonb_build_object('status', v_before), jsonb_build_object('status', p_status), nullif(trim(p_note), ''));
end;
$$;
revoke all on function public.admin_update_report(uuid, public.report_status, text) from public, anon;
grant execute on function public.admin_update_report(uuid, public.report_status, text) to authenticated;

alter table public.reports enable row level security;

create policy "reports: reporter or admin read" on public.reports
  for select to authenticated
  using (reporter_id = (select auth.uid()) or (select private.is_admin()));
-- File a report: only as yourself, only as `open`, and only about a booking or
-- message you took part in.
create policy "reports: file own" on public.reports
  for insert to authenticated
  with check (
    reporter_id = (select auth.uid())
    and status = 'open'
    and (booking_id is null or private.is_booking_participant(booking_id))
    and (message_id is null or private.is_conversation_participant(private.message_conversation(message_id)))
  );

revoke all on public.reports from anon;
revoke insert, update, delete, truncate on public.reports from authenticated;
grant insert (reporter_id, reported_user_id, booking_id, message_id, reason, details) on public.reports to authenticated;

-- Admins may read individually reported messages (not whole chats).
create policy "messages: admin read reported" on public.messages
  for select to authenticated
  using ((select private.is_admin()) and private.message_is_reported(id));

-- -----------------------------------------------------------------------------
-- Admin dashboard statistics
-- -----------------------------------------------------------------------------
create function public.admin_platform_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  return jsonb_build_object(
    'users',                 (select count(*) from public.profiles),
    'suspended_users',       (select count(*) from public.profiles where suspended_at is not null),
    'users_by_role',         (select coalesce(jsonb_object_agg(role, n), '{}') from
                               (select role, count(*) n from public.user_roles group by role) r),
    'identity_by_status',    (select coalesce(jsonb_object_agg(status, n), '{}') from
                               (select status, count(*) n from public.identity_verifications group by status) s),
    'pending_credentials',   (select count(*) from public.professional_credentials where status = 'pending'),
    'pending_police',        (select count(*) from public.police_verifications where status = 'pending'),
    'listed_providers',      (select count(*) from public.provider_profiles where is_listed),
    'bookings_by_status',    (select coalesce(jsonb_object_agg(status, n), '{}') from
                               (select status, count(*) n from public.bookings group by status) b),
    'disputed_payments',     (select count(*) from public.bookings where payment_status = 'disputed'),
    'open_reports',          (select count(*) from public.reports where status in ('open', 'in_review'))
  );
end;
$$;
revoke all on function public.admin_platform_stats() from public, anon;
grant execute on function public.admin_platform_stats() to authenticated;

-- ===================== 20261210000800_fk_indexes.sql =====================
-- Covering indexes for foreign keys flagged by the Supabase performance advisor.
-- Additive only; no data changes.
create index if not exists bookings_cancelled_by_idx on public.bookings (cancelled_by);
create index if not exists bookings_payment_updated_by_idx on public.bookings (payment_updated_by);
create index if not exists identity_verifications_reviewed_by_idx on public.identity_verifications (reviewed_by);
create index if not exists police_verifications_reviewed_by_idx on public.police_verifications (reviewed_by);
create index if not exists professional_credentials_reviewed_by_idx on public.professional_credentials (reviewed_by);
create index if not exists reports_handled_by_idx on public.reports (handled_by);
create index if not exists user_roles_granted_by_idx on public.user_roles (granted_by);

-- ===================== 20261210000900_security_hardening.sql =====================
-- =============================================================================
-- Security & design hardening (audit of migrations 1-8).
-- Additive / tightening only: no rows are deleted or rewritten.
--
-- 1. Calendar conflicts now cover ALL engagement types. Previously only
--    one_time and live_in bookings blocked a provider's time, so two families
--    could hire the same provider for overlapping part-time/permanent shifts,
--    or book a one-off visit inside a permanent shift.
-- 2. Addresses that back a pending/verified identity check or an active booking
--    can no longer be edited in place (the provider would otherwise be sent to
--    a different address than the one confirmed). Column grants narrowed.
-- 3. profiles.suspension_reason is no longer readable by anon or by booking /
--    conversation counterparts. Admins read it from admin_audit_logs.
--    NOTE: column-level SELECT means clients must list profile columns
--    explicitly (`select('display_name, ...')`, never `select('*')`).
-- 4. Provider-owned tables reference provider_profiles instead of auth.users,
--    so services, availability, time off, credentials, police checks and
--    favourites can only exist for real provider accounts.
-- =============================================================================

-- 1. Calendar conflicts -----------------------------------------------------------

-- A booking's occupied time as "pieces": a date range, the weekdays worked in
-- it, and the daily window (local Asia/Karachi time). One-time bookings become
-- one piece per calendar day; live-in occupies whole days.
create function private.booking_pieces(p_booking_id uuid)
returns table (d_from date, d_to date, days smallint[], t_from time, t_to time)
language sql stable security definer set search_path = ''
as $$
  select d::date, d::date, array[extract(dow from d)::smallint],
         case when d::date = (lower(b.during) at time zone 'Asia/Karachi')::date
              then (lower(b.during) at time zone 'Asia/Karachi')::time else time '00:00' end,
         case when d::date = (upper(b.during) at time zone 'Asia/Karachi')::date
              then (upper(b.during) at time zone 'Asia/Karachi')::time else time '24:00' end
  from public.bookings b
  cross join lateral generate_series(
    (lower(b.during) at time zone 'Asia/Karachi')::date::timestamp,
    ((upper(b.during) at time zone 'Asia/Karachi') - interval '1 microsecond')::date::timestamp,
    interval '1 day') as d
  where b.id = p_booking_id and b.engagement_type = 'one_time'
  union all
  select e.start_date, e.end_date,
         case when b.engagement_type = 'live_in' then array[0,1,2,3,4,5,6]::smallint[] else e.working_days end,
         case when b.engagement_type = 'live_in' then time '00:00' else coalesce(e.daily_start_time, time '00:00') end,
         case when b.engagement_type = 'live_in' then time '24:00' else coalesce(e.daily_end_time, time '24:00') end
  from public.bookings b
  join public.employment_details e on e.booking_id = b.id
  where b.id = p_booking_id and b.engagement_type <> 'one_time';
$$;

-- Does any date in [p_from, p_to] (p_to null = open-ended) fall on one of p_days?
create function private.share_weekday(p_from date, p_to date, p_days smallint[])
returns boolean
language sql immutable set search_path = ''
as $$
  select case
    when coalesce(cardinality(p_days), 0) = 0 then false
    when p_to is null or p_to - p_from >= 6 then true
    else exists (
      select 1 from generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d
      where extract(dow from d)::smallint = any (p_days)
    )
  end;
$$;

-- True when the booking overlaps any OTHER confirmed booking of the same provider.
create function private.booking_conflicts(p_booking_id uuid)
returns boolean
language sql security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.bookings b
    join public.bookings o
      on o.provider_id = b.provider_id and o.id <> b.id
     and o.status = 'confirmed' and o.during && b.during
    cross join lateral private.booking_pieces(b.id) p
    cross join lateral private.booking_pieces(o.id) q
    where b.id = p_booking_id
      and greatest(p.d_from, q.d_from)
          <= least(coalesce(p.d_to, 'infinity'::date), coalesce(q.d_to, 'infinity'::date))
      and p.t_from < q.t_to and q.t_from < p.t_to
      and private.share_weekday(
            greatest(p.d_from, q.d_from),
            nullif(least(coalesce(p.d_to, 'infinity'::date), coalesce(q.d_to, 'infinity'::date)), 'infinity'::date),
            array(select unnest(p.days) intersect select unnest(q.days))::smallint[])
  );
$$;

-- Runs for every new request and every confirmation, whichever code path wrote
-- it. A per-provider advisory lock serialises concurrent confirmations so two
-- overlapping employment agreements cannot both be accepted.
create function private.guard_booking_conflict()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_booking uuid;
  v_provider uuid;
  v_status public.booking_status;
begin
  if tg_table_name = 'employment_details' then
    v_booking := new.booking_id;
  else
    v_booking := new.id;
  end if;
  select provider_id, status into v_provider, v_status from public.bookings where id = v_booking;
  if v_status is null or v_status not in ('pending', 'confirmed') then
    return null;
  end if;
  perform pg_advisory_xact_lock(hashtextextended('gharsathi.provider_calendar:' || v_provider::text, 0));
  if private.booking_conflicts(v_booking) then
    raise exception 'The provider is already booked at this time' using errcode = 'GS004';
  end if;
  return null;
end;
$$;

create trigger bookings_calendar_guard
  after insert or update of status on public.bookings
  for each row when (new.status in ('pending', 'confirmed'))
  execute function private.guard_booking_conflict();

create trigger employment_details_calendar_guard
  after insert or update of start_date, end_date, working_days, daily_start_time, daily_end_time
  on public.employment_details
  for each row execute function private.guard_booking_conflict();

revoke all on function private.booking_pieces(uuid) from public, anon, authenticated;
revoke all on function private.booking_conflicts(uuid) from public, anon, authenticated;
revoke all on function private.guard_booking_conflict() from public, anon, authenticated;

-- Busy periods now include confirmed part-time / permanent shifts (times only).
create or replace function public.get_provider_busy_periods(p_provider_id uuid, p_from timestamptz, p_to timestamptz)
returns table (starts_at timestamptz, ends_at timestamptz)
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_to <= p_from or p_to - p_from > interval '62 days' then
    raise exception 'Window must be positive and at most 62 days' using errcode = '22023';
  end if;
  if not (private.is_provider_public(p_provider_id) or p_provider_id = (select auth.uid())) then
    return;
  end if;

  return query
    select s.starts_at, s.ends_at from (
      select lower(b.during) as starts_at, upper(b.during) as ends_at
      from public.bookings b
      where b.provider_id = p_provider_id and b.status = 'confirmed'
        and b.engagement_type in ('one_time', 'live_in')
        and b.during && tstzrange(p_from, p_to, '[)')
      union all
      select (d::date + coalesce(e.daily_start_time, time '00:00')) at time zone 'Asia/Karachi',
             (d::date + coalesce(e.daily_end_time, time '24:00')) at time zone 'Asia/Karachi'
      from public.bookings b
      join public.employment_details e on e.booking_id = b.id
      cross join lateral generate_series(
        greatest(e.start_date, (p_from at time zone 'Asia/Karachi')::date)::timestamp,
        least(coalesce(e.end_date, 'infinity'::date), (p_to at time zone 'Asia/Karachi')::date)::timestamp,
        interval '1 day') as d
      where b.provider_id = p_provider_id and b.status = 'confirmed'
        and b.engagement_type in ('part_time', 'permanent')
        and extract(dow from d)::smallint = any (e.working_days)
      union all
      select t.starts_at, t.ends_at
      from public.time_off t
      where t.provider_id = p_provider_id and t.period && tstzrange(p_from, p_to, '[)')
    ) s
    where tstzrange(s.starts_at, s.ends_at, '[)') && tstzrange(p_from, p_to, '[)')
    order by 1;
end;
$$;

-- 2. Addresses ---------------------------------------------------------------------

revoke insert, update on public.addresses from authenticated;
grant insert (user_id, label, address_line, area_id, landmark, is_primary) on public.addresses to authenticated;
grant update (label, address_line, area_id, landmark, is_primary) on public.addresses to authenticated;

create function private.guard_address_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (new.address_line, new.area_id, new.landmark) is distinct from (old.address_line, old.area_id, old.landmark) then
    if exists (select 1 from public.identity_verifications
               where residential_address_id = old.id and status in ('pending', 'verified')) then
      raise exception 'This address is part of your identity verification and cannot be edited. Add a new address instead.'
        using errcode = '55000';
    end if;
    if exists (select 1 from public.bookings
               where address_id = old.id and status in ('pending', 'confirmed')) then
      raise exception 'This address is used by an active booking and cannot be edited. Add a new address instead.'
        using errcode = '55000';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_address_change() from public, anon, authenticated;

create trigger addresses_guard_change
  before update on public.addresses
  for each row execute function private.guard_address_change();

-- 3. Profiles: hide suspension_reason ---------------------------------------------

revoke select on public.profiles from anon, authenticated;
grant select (id, display_name, avatar_path, city_id, area_id) on public.profiles to anon;
grant select (id, display_name, avatar_path, city_id, area_id, locale, suspended_at, created_at, updated_at)
  on public.profiles to authenticated;

-- 4. Provider-owned rows must belong to a provider profile --------------------------

alter table public.provider_services
  drop constraint provider_services_provider_id_fkey,
  add constraint provider_services_provider_id_fkey
    foreign key (provider_id) references public.provider_profiles (user_id) on delete cascade;
alter table public.availability
  drop constraint availability_provider_id_fkey,
  add constraint availability_provider_id_fkey
    foreign key (provider_id) references public.provider_profiles (user_id) on delete cascade;
alter table public.time_off
  drop constraint time_off_provider_id_fkey,
  add constraint time_off_provider_id_fkey
    foreign key (provider_id) references public.provider_profiles (user_id) on delete cascade;
alter table public.professional_credentials
  drop constraint professional_credentials_provider_id_fkey,
  add constraint professional_credentials_provider_id_fkey
    foreign key (provider_id) references public.provider_profiles (user_id) on delete cascade;
alter table public.police_verifications
  drop constraint police_verifications_provider_id_fkey,
  add constraint police_verifications_provider_id_fkey
    foreign key (provider_id) references public.provider_profiles (user_id) on delete cascade;
alter table public.favourites
  drop constraint favourites_provider_id_fkey,
  add constraint favourites_provider_id_fkey
    foreign key (provider_id) references public.provider_profiles (user_id) on delete cascade;

-- ===================== 20261210001000_auth_phone_sync.sql =====================
-- =============================================================================
-- Auth: keep user_private.phone_verified_at in step with Supabase Auth.
--
-- * When Auth confirms a phone (SMS OTP via updateUser({ phone }) + verifyOtp
--   type 'phone_change'), copy it into user_private and stamp phone_verified_at.
--   Clients cannot write phone_verified_at themselves (no column grant).
-- * The existing reset_phone_verification trigger (foundation) still clears the
--   stamp when the user edits their phone; it is replaced so it no longer also
--   clears the stamp the Auth sync sets in the same statement.
-- Only Pakistani mobiles (+923XXXXXXXXX) are mirrored; anything else is left
-- alone so an unusual Auth value can never break the Auth update itself.
-- =============================================================================

create function private.sync_confirmed_phone()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_phone text := '+' || ltrim(coalesce(new.phone, ''), '+');
begin
  if new.phone_confirmed_at is not null
     and v_phone ~ '^\+923[0-9]{9}$'
     and (old.phone_confirmed_at is distinct from new.phone_confirmed_at or old.phone is distinct from new.phone) then
    update public.user_private
    set phone = v_phone, phone_verified_at = new.phone_confirmed_at
    where user_id = new.id;
  end if;
  return new;
end;
$$;
revoke all on function private.sync_confirmed_phone() from public, anon, authenticated;

create trigger on_auth_user_phone_confirmed
  after update of phone, phone_confirmed_at on auth.users
  for each row execute function private.sync_confirmed_phone();

-- The foundation migration created this trigger function to clear the stamp on
-- every phone change. Replace it (same trigger, same signature) so the Auth sync
-- above can change the number and set a new stamp in one statement.
create or replace function private.reset_phone_verification()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.phone is distinct from old.phone
     and new.phone_verified_at is not distinct from old.phone_verified_at then
    new.phone_verified_at := null;
  end if;
  return new;
end;
$$;

-- Record these migrations in Supabase's migration history.
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261210000400', 'services_and_availability'),
  ('20261210000500', 'bookings'),
  ('20261210000600', 'messaging_and_notifications'),
  ('20261210000700', 'reviews_reports_admin'),
  ('20261210000800', 'fk_indexes'),
  ('20261210000900', 'security_hardening'),
  ('20261210001000', 'auth_phone_sync')
on conflict (version) do nothing;
