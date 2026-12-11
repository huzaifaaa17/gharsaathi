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
