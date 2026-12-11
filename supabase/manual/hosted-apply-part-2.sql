-- GharSaathi: apply to the HOSTED project via Dashboard > SQL Editor.
-- Generated from supabase/migrations; run part 1 first, then part 2, each as one run.
-- Safe to run once only: it stops with an error (and changes nothing) if already applied.

-- ===================== 20261211000400_booking_engine.sql =====================
-- =============================================================================
-- 14. Booking and scheduling engine v2.
--
-- Builds on migration 5 (bookings, employment_details, RPCs) and migration 9
-- (calendar-conflict guard with a per-provider advisory lock).
--
-- Slot policy
--   * PENDING requests do NOT hold a slot. Several customers may request the
--     same time; the provider's first acceptance wins. Accepting a request
--     atomically REJECTS every other pending request that overlaps it (and the
--     rest of their packages), with a note to those customers.
--   * Pending requests expire when unanswered by response_due_at
--     (48 h after the request, or the start time if sooner; 7 days for job
--     offers). Expiry is enforced lazily (respond_to_booking refuses expired
--     requests) and by a pg_cron job every 10 minutes when pg_cron exists.
--   * CONFIRMED bookings never overlap for one provider, across ALL engagement
--     types (hourly/daily visits, sessions, part-time, permanent, live-in):
--     exclusion constraint + the migration-9 trigger under an advisory lock.
--     The trigger now also runs when a booking's time changes (reschedule).
--
-- New
--   * Packages: N sessions at a fixed package price (physiotherapy/nursing),
--     all scheduled up front and accepted or declined together.
--   * Follow-ups: a new session linked to an earlier healthcare booking.
--   * Rescheduling: a customer moves their own pending request directly; any
--     other change is a PROPOSAL the other party accepts or declines.
--   * Package cancellation, employment notice, house-helper terms (weekly
--     holiday, room, food, annual leave), category rules for pricing, a cap on
--     open requests per customer, and a public "calendar changed" signal for
--     real-time availability (no private data in it).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Category rules: which engagement types and price units a category allows.
-- -----------------------------------------------------------------------------
alter table public.service_categories
  add column allowed_engagements public.engagement_type[] not null
    default array['one_time', 'part_time', 'permanent', 'live_in']::public.engagement_type[],
  add column allowed_pricing public.pricing_unit[] not null
    default array['hourly', 'daily', 'monthly', 'fixed']::public.pricing_unit[];

update public.service_categories
set allowed_engagements = array['one_time', 'part_time', 'permanent', 'live_in']::public.engagement_type[],
    allowed_pricing = array['hourly', 'daily', 'per_session', 'fixed', 'package', 'monthly']::public.pricing_unit[]
where slug = 'nursing';
update public.service_categories
set allowed_engagements = array['one_time']::public.engagement_type[],
    allowed_pricing = array['per_session', 'fixed', 'package']::public.pricing_unit[]
where slug = 'physiotherapy';

-- -----------------------------------------------------------------------------
-- Services: packages
-- -----------------------------------------------------------------------------
alter table public.provider_services
  add column package_sessions smallint check (package_sessions between 2 and 50),
  drop constraint provider_services_pricing_matches_engagement,
  add constraint provider_services_pricing_matches_engagement check (
    (engagement_type = 'one_time' and pricing_unit in ('hourly', 'daily', 'per_session', 'fixed', 'package'))
    or (engagement_type in ('part_time', 'permanent', 'live_in') and pricing_unit = 'monthly')),
  drop constraint provider_services_session_length,
  add constraint provider_services_session_length check (
    pricing_unit not in ('per_session', 'fixed', 'package') or session_minutes is not null),
  add constraint provider_services_package_sessions check ((pricing_unit = 'package') = (package_sessions is not null)),
  add constraint provider_services_package_price check (pricing_unit <> 'package' or price_pkr >= package_sessions);

grant insert (package_sessions), update (package_sessions) on public.provider_services to authenticated;

create function private.guard_service_shape()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_cat public.service_categories;
begin
  select * into v_cat from public.service_categories where id = new.category_id;
  if not (new.engagement_type = any (v_cat.allowed_engagements)) then
    raise exception '% does not offer % arrangements', v_cat.name, replace(new.engagement_type::text, '_', '-')
      using errcode = '22023';
  end if;
  if not (new.pricing_unit = any (v_cat.allowed_pricing)) then
    raise exception '% cannot be priced %', v_cat.name, replace(new.pricing_unit::text, '_', ' ')
      using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_service_shape() from public, anon, authenticated;

create trigger provider_services_shape
  before insert or update of category_id, engagement_type, pricing_unit on public.provider_services
  for each row execute function private.guard_service_shape();

-- -----------------------------------------------------------------------------
-- Packages
-- -----------------------------------------------------------------------------
create table public.booking_packages (
  id              uuid primary key default gen_random_uuid(),
  customer_id     uuid not null references auth.users (id),
  provider_id     uuid not null references auth.users (id),
  service_id      uuid references public.provider_services (id) on delete set null,
  category_id     smallint not null references public.service_categories (id),
  title           text not null check (char_length(title) between 3 and 100),
  sessions_total  smallint not null check (sessions_total between 2 and 50),
  session_minutes smallint not null check (session_minutes between 15 and 720),
  price_pkr       integer not null check (price_pkr > 0),
  created_at      timestamptz not null default now(),
  check (customer_id <> provider_id)
);
create index booking_packages_customer_idx on public.booking_packages (customer_id);
create index booking_packages_provider_idx on public.booking_packages (provider_id);
create index booking_packages_service_idx on public.booking_packages (service_id);
create index booking_packages_category_idx on public.booking_packages (category_id);

alter table public.booking_packages enable row level security;
create policy "booking_packages: participants or admin read" on public.booking_packages
  for select to authenticated
  using ((select auth.uid()) in (customer_id, provider_id) or (select private.is_admin()));
revoke all on public.booking_packages from anon;
revoke insert, update, delete, truncate on public.booking_packages from authenticated;

-- -----------------------------------------------------------------------------
-- Booking columns
-- -----------------------------------------------------------------------------
alter table public.bookings
  add column response_due_at    timestamptz,
  add column package_id         uuid references public.booking_packages (id) on delete restrict,
  add column follow_up_of       uuid references public.bookings (id) on delete set null,
  add column proposed_starts_at timestamptz,
  add column proposed_ends_at   timestamptz,
  add column proposed_by        uuid references auth.users (id) on delete set null,
  add column proposed_at        timestamptz,
  add column proposal_note      text check (char_length(proposal_note) <= 500),
  add column reschedule_count   smallint not null default 0 check (reschedule_count between 0 and 20),
  add constraint bookings_proposal_complete check (
    (proposed_starts_at is null) = (proposed_by is null)
    and (proposed_starts_at is null) = (proposed_ends_at is null)
    and (proposed_ends_at is null or proposed_ends_at > proposed_starts_at));

update public.bookings
set response_due_at = least(starts_at, created_at + interval '48 hours')
where response_due_at is null;
alter table public.bookings alter column response_due_at set not null;

create index bookings_package_idx on public.bookings (package_id);
create index bookings_follow_up_idx on public.bookings (follow_up_of);
create index bookings_proposed_by_idx on public.bookings (proposed_by);
create index bookings_pending_due_idx on public.bookings (response_due_at) where status = 'pending';

create function private.set_response_due()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  new.response_due_at := least(new.starts_at, coalesce(new.response_due_at, now() + interval '48 hours'));
  return new;
end;
$$;
revoke all on function private.set_response_due() from public, anon, authenticated;

create trigger bookings_response_due
  before insert on public.bookings
  for each row execute function private.set_response_due();

-- The calendar guard also runs when a booking's time changes (rescheduling).
drop trigger bookings_calendar_guard on public.bookings;
create trigger bookings_calendar_guard
  after insert or update of status, starts_at, ends_at on public.bookings
  for each row when (new.status in ('pending', 'confirmed'))
  execute function private.guard_booking_conflict();

-- -----------------------------------------------------------------------------
-- House-helper / employment terms
-- -----------------------------------------------------------------------------
alter table public.employment_details
  add column weekly_holiday     smallint check (weekly_holiday between 0 and 6),
  add column room_details       text check (char_length(room_details) <= 300),
  add column food_details       text check (char_length(food_details) <= 300),
  add column annual_leave_days  smallint not null default 0 check (annual_leave_days between 0 and 60),
  add column terminated_by      uuid references auth.users (id) on delete set null,
  add column termination_reason text check (char_length(termination_reason) <= 1000),
  add column notice_given_at    timestamptz,
  add constraint employment_holiday_not_workday check (weekly_holiday is null or not (weekly_holiday = any (working_days)));
create index employment_details_terminated_by_idx on public.employment_details (terminated_by);

-- -----------------------------------------------------------------------------
-- Overlap helpers
-- -----------------------------------------------------------------------------
-- Do two bookings occupy the same provider time? (Same piece logic as
-- private.booking_conflicts, for one pair.)
create function private.bookings_overlap(p_a uuid, p_b uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from private.booking_pieces(p_a) p
    cross join private.booking_pieces(p_b) q
    where greatest(p.d_from, q.d_from)
          <= least(coalesce(p.d_to, 'infinity'::date), coalesce(q.d_to, 'infinity'::date))
      and p.t_from < q.t_to and q.t_from < p.t_to
      and private.share_weekday(
            greatest(p.d_from, q.d_from),
            nullif(least(coalesce(p.d_to, 'infinity'::date), coalesce(q.d_to, 'infinity'::date)), 'infinity'::date),
            array(select unnest(p.days) intersect select unnest(q.days))::smallint[])
  );
$$;
revoke all on function private.bookings_overlap(uuid, uuid) from public, anon, authenticated;

-- Would a one-off visit [p_start, p_end) clash with any CONFIRMED booking of
-- the provider (including part-time/permanent shifts and live-in agreements)?
create function private.range_conflicts(p_provider_id uuid, p_start timestamptz, p_end timestamptz)
returns boolean
language sql stable security definer set search_path = ''
as $$
  with pieces as (
    select d::date as day,
           case when d::date = (p_start at time zone 'Asia/Karachi')::date
                then (p_start at time zone 'Asia/Karachi')::time else time '00:00' end as t_from,
           case when d::date = (p_end at time zone 'Asia/Karachi')::date
                then (p_end at time zone 'Asia/Karachi')::time else time '24:00' end as t_to
    from generate_series((p_start at time zone 'Asia/Karachi')::date::timestamp,
                         ((p_end at time zone 'Asia/Karachi') - interval '1 microsecond')::date::timestamp,
                         interval '1 day') as d
  )
  select exists (
    select 1
    from public.bookings o
    cross join lateral private.booking_pieces(o.id) q
    join pieces p on p.day between q.d_from and coalesce(q.d_to, 'infinity'::date)
    where o.provider_id = p_provider_id
      and o.status = 'confirmed'
      and o.during && tstzrange(p_start, p_end, '[)')
      and extract(dow from p.day)::smallint = any (q.days)
      and p.t_from < q.t_to and q.t_from < p.t_to
  );
$$;
revoke all on function private.range_conflicts(uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Shared validation for one-off bookings
-- -----------------------------------------------------------------------------
create function private.bookable_service(p_service_id uuid, p_customer uuid)
returns public.provider_services
language plpgsql stable security definer set search_path = ''
as $$
declare
  v_service public.provider_services;
begin
  select * into v_service from public.provider_services where id = p_service_id;
  if v_service.id is null or not v_service.is_active
     or not private.is_provider_public(v_service.provider_id)
     or not private.can_offer_category(v_service.provider_id, v_service.category_id) then
    raise exception 'This service is not available for booking' using errcode = 'GS002';
  end if;
  if v_service.provider_id = p_customer then
    raise exception 'You cannot book your own service' using errcode = '22023';
  end if;
  return v_service;
end;
$$;
revoke all on function private.bookable_service(uuid, uuid) from public, anon, authenticated;

-- The provider works then, is not on leave, and it is far enough ahead.
create function private.assert_slot_open(p_provider_id uuid, p_start timestamptz, p_end timestamptz)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_start is null or p_start < now() + interval '30 minutes' then
    raise exception 'Bookings must start at least 30 minutes from now' using errcode = '22023';
  end if;
  if p_start > now() + interval '180 days' then
    raise exception 'Bookings can be made at most 180 days ahead' using errcode = '22023';
  end if;
  if not private.within_availability(p_provider_id, p_start, p_end) then
    raise exception 'The provider is not available at this time' using errcode = 'GS003';
  end if;
  if private.overlaps_time_off(p_provider_id, tstzrange(p_start, p_end, '[)')) then
    raise exception 'The provider is on leave at this time' using errcode = 'GS003';
  end if;
end;
$$;
revoke all on function private.assert_slot_open(uuid, timestamptz, timestamptz) from public, anon, authenticated;

-- Anti-spam: at most 20 open (unanswered, not yet due) requests per customer.
create function private.assert_request_capacity(p_customer uuid)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if (select count(*) from public.bookings
      where customer_id = p_customer and status = 'pending' and response_due_at > now()) >= 20 then
    raise exception 'You have too many open requests. Wait for answers or cancel some first.' using errcode = '55000';
  end if;
end;
$$;
revoke all on function private.assert_request_capacity(uuid) from public, anon, authenticated;

create function private.insert_one_time_booking(
  p_customer      uuid,
  p_service       public.provider_services,
  p_starts_at     timestamptz,
  p_ends_at       timestamptz,
  p_pricing_unit  public.pricing_unit,
  p_unit_price    integer,
  p_quantity      numeric,
  p_total         integer,
  p_address_id    uuid,
  p_note          text,
  p_package_id    uuid default null,
  p_follow_up_of  uuid default null,
  p_response_due  timestamptz default null
)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_address public.addresses;
  v_id uuid;
begin
  if p_ends_at - p_starts_at > interval '31 days' then
    raise exception 'A single booking cannot exceed 31 days' using errcode = '22023';
  end if;
  select * into v_address from public.addresses where id = p_address_id and user_id = p_customer;
  if v_address.id is null then
    raise exception 'Address not found' using errcode = '42501';
  end if;
  perform private.assert_slot_open(p_service.provider_id, p_starts_at, p_ends_at);

  insert into public.bookings (
    customer_id, provider_id, service_id, category_id, engagement_type, pricing_unit,
    unit_price_pkr, quantity, total_price_pkr, starts_at, ends_at, address_id, area_id,
    customer_note, package_id, follow_up_of, response_due_at
  ) values (
    p_customer, p_service.provider_id, p_service.id, p_service.category_id, 'one_time', p_pricing_unit,
    p_unit_price, p_quantity, p_total, p_starts_at, p_ends_at, v_address.id, v_address.area_id,
    nullif(btrim(p_note), ''), p_package_id, p_follow_up_of, p_response_due
  )
  returning id into v_id;
  return v_id;
end;
$$;
revoke all on function private.insert_one_time_booking(uuid, public.provider_services, timestamptz, timestamptz,
  public.pricing_unit, integer, numeric, integer, uuid, text, uuid, uuid, timestamptz) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- RPC: one-off appointment (hourly / daily / one session / fixed visit)
-- -----------------------------------------------------------------------------
create or replace function public.create_booking(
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
  v_ends_at timestamptz;
  v_id uuid;
begin
  perform private.assert_can_book(v_uid);
  perform private.assert_request_capacity(v_uid);
  v_service := private.bookable_service(p_service_id, v_uid);

  if v_service.engagement_type <> 'one_time' then
    raise exception 'Use an employment request for % services', v_service.engagement_type using errcode = '22023';
  end if;
  if v_service.pricing_unit = 'package' then
    raise exception 'Choose the session times for this package' using errcode = '22023';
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

  v_ends_at := p_starts_at + case v_service.pricing_unit
    when 'hourly'      then make_interval(mins => (p_quantity * 60)::integer)
    when 'daily'       then make_interval(days => p_quantity::integer)
    when 'per_session' then make_interval(mins => (p_quantity * v_service.session_minutes)::integer)
    when 'fixed'       then make_interval(mins => v_service.session_minutes)
  end;

  v_id := private.insert_one_time_booking(
    v_uid, v_service, p_starts_at, v_ends_at, v_service.pricing_unit, v_service.price_pkr, p_quantity,
    round(v_service.price_pkr * p_quantity)::integer, p_address_id, p_note);

  perform private.notify(v_service.provider_id, 'booking.requested', 'New booking request',
    'You have a new booking request.', '/provider/bookings/' || v_id);
  return v_id;
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: package of N sessions, all times chosen up front. Returns the package id.
-- -----------------------------------------------------------------------------
create function public.create_package_booking(
  p_service_id     uuid,
  p_session_starts timestamptz[],
  p_address_id     uuid,
  p_note           text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_service public.provider_services;
  v_starts timestamptz[];
  v_len interval;
  v_package uuid;
  v_unit integer;
  v_due timestamptz;
  i integer;
begin
  perform private.assert_can_book(v_uid);
  perform private.assert_request_capacity(v_uid);
  v_service := private.bookable_service(p_service_id, v_uid);
  if v_service.pricing_unit <> 'package' then
    raise exception 'This service is not a package' using errcode = '22023';
  end if;

  select array_agg(s order by s) into v_starts from unnest(p_session_starts) s;
  if coalesce(cardinality(v_starts), 0) <> v_service.package_sessions then
    raise exception 'Choose exactly % session times', v_service.package_sessions using errcode = '22023';
  end if;
  v_len := make_interval(mins => v_service.session_minutes);
  for i in 2 .. cardinality(v_starts) loop
    if v_starts[i] < v_starts[i - 1] + v_len then
      raise exception 'Package sessions cannot overlap each other' using errcode = '22023';
    end if;
  end loop;
  if v_starts[cardinality(v_starts)] - v_starts[1] > interval '120 days' then
    raise exception 'A package must be completed within 120 days' using errcode = '22023';
  end if;

  insert into public.booking_packages (customer_id, provider_id, service_id, category_id, title, sessions_total,
                                       session_minutes, price_pkr)
  values (v_uid, v_service.provider_id, v_service.id, v_service.category_id, v_service.title,
          v_service.package_sessions, v_service.session_minutes, v_service.price_pkr)
  returning id into v_package;

  -- The package price is split across sessions; the last carries the remainder.
  v_unit := v_service.price_pkr / v_service.package_sessions;
  v_due := least(v_starts[1], now() + interval '48 hours');
  for i in 1 .. cardinality(v_starts) loop
    perform private.insert_one_time_booking(
      v_uid, v_service, v_starts[i], v_starts[i] + v_len, 'package', v_unit, 1,
      case when i = cardinality(v_starts) then v_service.price_pkr - v_unit * (cardinality(v_starts) - 1) else v_unit end,
      p_address_id, p_note, v_package, null, v_due);
  end loop;

  perform private.notify(v_service.provider_id, 'booking.requested', 'New package request',
    'You have a new package request.', '/provider/bookings');
  return v_package;
end;
$$;
revoke all on function public.create_package_booking(uuid, timestamptz[], uuid, text) from public, anon;
grant execute on function public.create_package_booking(uuid, timestamptz[], uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: follow-up session after an earlier healthcare booking (customer).
-- -----------------------------------------------------------------------------
create function public.request_follow_up(p_booking_id uuid, p_starts_at timestamptz, p_note text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_b public.bookings;
  v_service public.provider_services;
  v_minutes integer;
  v_unit integer;
  v_quantity numeric;
  v_pricing public.pricing_unit;
  v_id uuid;
begin
  perform private.assert_can_book(v_uid);
  perform private.assert_request_capacity(v_uid);
  select * into v_b from public.bookings where id = p_booking_id;
  if v_b.id is null or v_b.customer_id is distinct from v_uid then
    raise exception 'Booking not found' using errcode = '42501';
  end if;
  if v_b.status not in ('confirmed', 'completed') or v_b.engagement_type <> 'one_time' then
    raise exception 'Follow-ups can only be booked after a confirmed or completed visit' using errcode = '55000';
  end if;
  if not exists (select 1 from public.service_categories where id = v_b.category_id and is_healthcare) then
    raise exception 'Follow-ups are for nursing and physiotherapy visits' using errcode = '22023';
  end if;
  if v_b.service_id is null then
    raise exception 'The original service is no longer offered' using errcode = 'GS002';
  end if;
  v_service := private.bookable_service(v_b.service_id, v_uid);

  case v_service.pricing_unit
    when 'hourly' then
      v_pricing := 'hourly'; v_quantity := v_b.quantity; v_unit := v_service.price_pkr;
      v_minutes := (v_b.quantity * 60)::integer;
    when 'per_session' then
      v_pricing := 'per_session'; v_quantity := 1; v_unit := v_service.price_pkr; v_minutes := v_service.session_minutes;
    when 'fixed' then
      v_pricing := 'fixed'; v_quantity := 1; v_unit := v_service.price_pkr; v_minutes := v_service.session_minutes;
    when 'package' then
      -- One extra session at the package's per-session rate.
      v_pricing := 'per_session'; v_quantity := 1; v_minutes := v_service.session_minutes;
      v_unit := greatest(1, v_service.price_pkr / v_service.package_sessions);
    else
      raise exception 'This service cannot have follow-ups' using errcode = '22023';
  end case;

  v_id := private.insert_one_time_booking(
    v_uid, v_service, p_starts_at, p_starts_at + make_interval(mins => v_minutes), v_pricing, v_unit, v_quantity,
    round(v_unit * v_quantity)::integer, v_b.address_id, p_note, null, v_b.id);

  perform private.notify(v_service.provider_id, 'booking.requested', 'Follow-up request',
    'A patient asked for a follow-up visit.', '/provider/bookings/' || v_id);
  return v_id;
end;
$$;
revoke all on function public.request_follow_up(uuid, timestamptz, text) from public, anon;
grant execute on function public.request_follow_up(uuid, timestamptz, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Lock order: every path that can CONFIRM or MOVE a booking takes the
-- per-provider calendar lock (the same key the migration-9 guard uses) BEFORE
-- any booking row lock, so concurrent answers queue up instead of deadlocking.
-- -----------------------------------------------------------------------------
create function private.lock_provider_calendar(p_booking_id uuid)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_provider uuid;
begin
  select provider_id into v_provider from public.bookings where id = p_booking_id;
  if v_provider is not null then
    perform pg_advisory_xact_lock(hashtextextended('gharsathi.provider_calendar:' || v_provider::text, 0));
  end if;
  return v_provider;
end;
$$;
revoke all on function private.lock_provider_calendar(uuid) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- When a booking is confirmed, overlapping PENDING requests are rejected
-- (with the rest of their packages).
-- -----------------------------------------------------------------------------
create function private.reject_overlapping_pending(p_confirmed uuid[])
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_provider uuid;
  v_ids uuid[];
  r record;
begin
  select provider_id into v_provider from public.bookings where id = p_confirmed[1];

  select array_agg(distinct o.id) into v_ids
  from public.bookings o
  where o.provider_id = v_provider and o.status = 'pending' and not (o.id = any (p_confirmed))
    and exists (select 1 from public.bookings b
                where b.id = any (p_confirmed) and b.during && o.during and private.bookings_overlap(b.id, o.id));
  if v_ids is null then
    return;
  end if;
  -- Packages are all-or-nothing.
  select array_agg(distinct id) into v_ids
  from public.bookings
  where status = 'pending'
    and (id = any (v_ids)
         or package_id in (select package_id from public.bookings where id = any (v_ids) and package_id is not null));

  update public.bookings
  set status = 'rejected', responded_at = now(),
      provider_note = 'The provider accepted another booking at this time.'
  where id = any (v_ids);

  for r in select distinct customer_id from public.bookings where id = any (v_ids) loop
    perform private.notify(r.customer_id, 'booking.rejected', 'Time no longer available',
      'The provider accepted another booking at the time you asked for. Please choose another time.',
      '/customer/bookings');
  end loop;
end;
$$;
revoke all on function private.reject_overlapping_pending(uuid[]) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- RPC: provider accepts or rejects. Packages are answered as a whole.
-- -----------------------------------------------------------------------------
create or replace function public.respond_to_booking(p_booking_id uuid, p_accept boolean, p_note text default null)
returns public.booking_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_b public.bookings;
  v_ids uuid[];
  v_id uuid;
  v_during tstzrange;
begin
  perform private.lock_provider_calendar(p_booking_id);
  select * into v_b from public.bookings where id = p_booking_id for update;
  if v_b.id is null or v_b.provider_id is distinct from v_uid then
    raise exception 'Booking not found' using errcode = '42501';
  end if;
  if v_b.status <> 'pending' then
    raise exception 'Only pending requests can be answered (current: %)', v_b.status using errcode = '55000';
  end if;

  select array_agg(id order by starts_at) into v_ids
  from public.bookings
  where status = 'pending' and (id = v_b.id or (v_b.package_id is not null and package_id = v_b.package_id));
  perform 1 from public.bookings where id = any (v_ids) for update;

  if v_b.response_due_at <= now()
     or (select min(starts_at) from public.bookings where id = any (v_ids)) <= now() then
    -- Too late to answer: record the expiry (no exception, so it is kept).
    update public.bookings set status = 'expired' where id = any (v_ids);
    return 'expired';
  end if;

  if not p_accept then
    update public.bookings
    set status = 'rejected', responded_at = now(), provider_note = nullif(btrim(p_note), '')
    where id = any (v_ids);
    perform private.notify(v_b.customer_id, 'booking.rejected', 'Booking declined',
      'The provider could not accept your request.', '/customer/bookings/' || p_booking_id);
    return 'rejected';
  end if;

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

  foreach v_id in array v_ids loop
    select during into v_during from public.bookings where id = v_id;
    if v_b.engagement_type in ('one_time', 'live_in') and private.overlaps_time_off(v_uid, v_during) then
      raise exception 'This booking overlaps your time off' using errcode = 'GS003';
    end if;
    begin
      update public.bookings
      set status = 'confirmed', responded_at = now(), provider_note = nullif(btrim(p_note), '')
      where id = v_id;
    exception when exclusion_violation then
      raise exception 'You already have a confirmed booking at this time' using errcode = 'GS004';
    end;
  end loop;
  update public.employment_details set provider_agreed_at = now() where booking_id = any (v_ids);
  perform private.reject_overlapping_pending(v_ids);

  perform private.notify(v_b.customer_id, 'booking.confirmed', 'Booking confirmed',
    'Your booking has been accepted.', '/customer/bookings/' || p_booking_id);
  return 'confirmed';
end;
$$;

-- -----------------------------------------------------------------------------
-- RPC: cancel a whole package (remaining sessions).
-- -----------------------------------------------------------------------------
create function public.cancel_package(p_package_id uuid, p_reason text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_p public.booking_packages;
  v_n integer;
begin
  select * into v_p from public.booking_packages where id = p_package_id;
  if v_p.id is null or v_uid not in (v_p.customer_id, v_p.provider_id) then
    raise exception 'Package not found' using errcode = '42501';
  end if;
  perform 1 from public.bookings where package_id = p_package_id for update;
  if exists (select 1 from public.bookings where package_id = p_package_id and status = 'confirmed')
     and (p_reason is null or char_length(btrim(p_reason)) < 3) then
    raise exception 'Please give a reason for cancelling a confirmed package' using errcode = '22023';
  end if;

  update public.bookings
  set status = 'cancelled', cancelled_at = now(), cancelled_by = v_uid, cancellation_reason = nullif(btrim(p_reason), '')
  where package_id = p_package_id and status in ('pending', 'confirmed') and starts_at > now();
  get diagnostics v_n = row_count;
  if v_n = 0 then
    raise exception 'No upcoming sessions to cancel' using errcode = '55000';
  end if;

  perform private.notify(case when v_uid = v_p.customer_id then v_p.provider_id else v_p.customer_id end,
    'booking.cancelled', 'Package cancelled', 'The remaining sessions of a package were cancelled.',
    case when v_uid = v_p.customer_id then '/provider/bookings' else '/customer/bookings' end);
  return v_n;
end;
$$;
revoke all on function public.cancel_package(uuid, text) from public, anon;
grant execute on function public.cancel_package(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: reschedule. Returns 'rescheduled' (applied) or 'proposed' (needs the
-- other party). Only one-off bookings; employment changes need new terms.
-- -----------------------------------------------------------------------------
create function public.propose_reschedule(p_booking_id uuid, p_new_starts_at timestamptz, p_note text default null)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_b public.bookings;
  v_new_end timestamptz;
begin
  perform private.lock_provider_calendar(p_booking_id);
  select * into v_b from public.bookings where id = p_booking_id for update;
  if v_b.id is null or v_uid not in (v_b.customer_id, v_b.provider_id) then
    raise exception 'Booking not found' using errcode = '42501';
  end if;
  if v_b.engagement_type <> 'one_time' then
    raise exception 'Employment terms are changed by agreeing new terms, not by rescheduling' using errcode = '22023';
  end if;
  if v_b.status not in ('pending', 'confirmed') or v_b.starts_at <= now() then
    raise exception 'Only upcoming pending or confirmed bookings can be rescheduled' using errcode = '55000';
  end if;
  if v_b.reschedule_count >= 5 then
    raise exception 'This booking has been rescheduled too many times; please cancel and book again' using errcode = '55000';
  end if;
  if p_new_starts_at = v_b.starts_at then
    raise exception 'Choose a different time' using errcode = '22023';
  end if;

  v_new_end := p_new_starts_at + (v_b.ends_at - v_b.starts_at);
  perform private.assert_slot_open(v_b.provider_id, p_new_starts_at, v_new_end);

  if v_b.status = 'pending' and v_uid = v_b.customer_id then
    update public.bookings
    set starts_at = p_new_starts_at, ends_at = v_new_end, reschedule_count = reschedule_count + 1,
        response_due_at = least(p_new_starts_at, now() + interval '48 hours'),
        proposed_starts_at = null, proposed_ends_at = null, proposed_by = null, proposed_at = null, proposal_note = null
    where id = p_booking_id;
    perform private.notify(v_b.provider_id, 'booking.rescheduled', 'Request moved',
      'A customer changed the time of their request.', '/provider/bookings/' || p_booking_id);
    return 'rescheduled';
  end if;

  update public.bookings
  set proposed_starts_at = p_new_starts_at, proposed_ends_at = v_new_end, proposed_by = v_uid,
      proposed_at = now(), proposal_note = nullif(btrim(p_note), '')
  where id = p_booking_id;
  perform private.notify(case when v_uid = v_b.customer_id then v_b.provider_id else v_b.customer_id end,
    'booking.reschedule_proposed', 'New time proposed', 'Please accept or decline the proposed new time.',
    case when v_uid = v_b.customer_id then '/provider/bookings/' else '/customer/bookings/' end || p_booking_id);
  return 'proposed';
end;
$$;
revoke all on function public.propose_reschedule(uuid, timestamptz, text) from public, anon;
grant execute on function public.propose_reschedule(uuid, timestamptz, text) to authenticated;

create function public.respond_to_reschedule(p_booking_id uuid, p_accept boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_b public.bookings;
begin
  perform private.lock_provider_calendar(p_booking_id);
  select * into v_b from public.bookings where id = p_booking_id for update;
  if v_b.id is null or v_uid not in (v_b.customer_id, v_b.provider_id) then
    raise exception 'Booking not found' using errcode = '42501';
  end if;
  if v_b.proposed_starts_at is null then
    raise exception 'There is no proposed time to answer' using errcode = '55000';
  end if;
  if v_b.proposed_by = v_uid then
    raise exception 'The other party must answer this proposal' using errcode = '42501';
  end if;

  if not p_accept or v_b.status not in ('pending', 'confirmed') then
    update public.bookings
    set proposed_starts_at = null, proposed_ends_at = null, proposed_by = null, proposed_at = null, proposal_note = null
    where id = p_booking_id;
    perform private.notify(v_b.proposed_by, 'booking.reschedule_declined', 'New time declined',
      'Your proposed time was not accepted; the booking keeps its original time.',
      case when v_b.proposed_by = v_b.customer_id then '/customer/bookings/' else '/provider/bookings/' end || p_booking_id);
    return 'declined';
  end if;

  perform private.assert_slot_open(v_b.provider_id, v_b.proposed_starts_at, v_b.proposed_ends_at);
  begin
    update public.bookings
    set starts_at = proposed_starts_at, ends_at = proposed_ends_at, reschedule_count = reschedule_count + 1,
        response_due_at = case when status = 'pending'
                               then least(proposed_starts_at, now() + interval '48 hours') else response_due_at end,
        proposed_starts_at = null, proposed_ends_at = null, proposed_by = null, proposed_at = null, proposal_note = null
    where id = p_booking_id;
  exception when exclusion_violation then
    raise exception 'The provider is already booked at the proposed time' using errcode = 'GS004';
  end;
  if v_b.status = 'confirmed' then
    -- The new time is now taken: pending requests that overlap it are declined.
    perform private.reject_overlapping_pending(array[p_booking_id]);
  end if;

  perform private.notify(v_b.proposed_by, 'booking.rescheduled', 'New time accepted',
    'The booking has moved to the new time.',
    case when v_b.proposed_by = v_b.customer_id then '/customer/bookings/' else '/provider/bookings/' end || p_booking_id);
  return 'rescheduled';
end;
$$;
revoke all on function public.respond_to_reschedule(uuid, boolean) from public, anon;
grant execute on function public.respond_to_reschedule(uuid, boolean) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: employment request with house-helper terms (replaces the old version;
-- the new parameters have defaults, so existing calls still work).
-- -----------------------------------------------------------------------------
drop function public.create_employment_request(uuid, date, date, smallint[], time, time, boolean, boolean, text,
  smallint, smallint, uuid, text);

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
  p_note               text default null,
  p_weekly_holiday     smallint default null,
  p_room_details       text default null,
  p_food_details       text default null,
  p_annual_leave_days  smallint default 0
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
  perform private.assert_request_capacity(v_uid);
  v_service := private.bookable_service(p_service_id, v_uid);
  if v_service.engagement_type = 'one_time' then
    raise exception 'Use a normal booking for one-time services' using errcode = '22023';
  end if;
  if p_start_date is null or p_start_date <= private.karachi_today() then
    raise exception 'Employment must start on a future date' using errcode = '22023';
  end if;
  if p_start_date > private.karachi_today() + 180 then
    raise exception 'Employment can start at most 180 days ahead' using errcode = '22023';
  end if;
  if v_service.engagement_type = 'live_in' then
    if p_accommodation is distinct from true then
      raise exception 'Live-in employment requires accommodation' using errcode = '22023';
    end if;
  elsif p_daily_start_time is null or p_daily_end_time is null then
    raise exception 'Daily working hours are required' using errcode = '22023';
  end if;
  if p_weekly_holiday is not null and p_weekly_holiday = any (p_working_days) then
    raise exception 'The weekly holiday cannot also be a working day' using errcode = '22023';
  end if;

  select * into v_address from public.addresses where id = p_address_id and user_id = v_uid;
  if v_address.id is null then
    raise exception 'Address not found' using errcode = '42501';
  end if;

  v_starts_at := p_start_date::timestamp at time zone 'Asia/Karachi';
  v_ends_at := case when p_end_date is null then null
                    else (p_end_date + 1)::timestamp at time zone 'Asia/Karachi' end;

  insert into public.bookings (
    customer_id, provider_id, service_id, category_id, engagement_type, pricing_unit,
    unit_price_pkr, quantity, total_price_pkr, starts_at, ends_at, address_id, area_id, customer_note,
    response_due_at
  ) values (
    v_uid, v_service.provider_id, v_service.id, v_service.category_id, v_service.engagement_type, 'monthly',
    v_service.price_pkr, 1, v_service.price_pkr, v_starts_at, v_ends_at, v_address.id, v_address.area_id,
    nullif(btrim(p_note), ''), now() + interval '72 hours'
  )
  returning id into v_id;

  insert into public.employment_details (
    booking_id, start_date, end_date, working_days, daily_start_time, daily_end_time, monthly_salary_pkr,
    accommodation_provided, meals_provided, duties, trial_period_days, notice_period_days,
    weekly_holiday, room_details, food_details, annual_leave_days
  ) values (
    v_id, p_start_date, p_end_date, p_working_days, p_daily_start_time, p_daily_end_time, v_service.price_pkr,
    coalesce(p_accommodation, false), coalesce(p_meals, false), btrim(p_duties),
    coalesce(p_trial_period_days, 0), coalesce(p_notice_period_days, 7),
    p_weekly_holiday, nullif(btrim(p_room_details), ''), nullif(btrim(p_food_details), ''),
    coalesce(p_annual_leave_days, 0)
  );

  perform private.notify(v_service.provider_id, 'booking.requested', 'New employment request',
    'A family wants to hire you.', '/provider/bookings/' || v_id);
  return v_id;
end;
$$;
revoke all on function public.create_employment_request(uuid, date, date, smallint[], time, time, boolean, boolean, text,
  smallint, smallint, uuid, text, smallint, text, text, smallint) from public, anon;
grant execute on function public.create_employment_request(uuid, date, date, smallint[], time, time, boolean, boolean, text,
  smallint, smallint, uuid, text, smallint, text, text, smallint) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: either party gives notice to end a confirmed employment agreement.
-- -----------------------------------------------------------------------------
create function public.give_employment_notice(p_booking_id uuid, p_last_day date, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_b public.bookings;
  v_e public.employment_details;
begin
  select * into v_b from public.bookings where id = p_booking_id for update;
  if v_b.id is null or v_uid not in (v_b.customer_id, v_b.provider_id) then
    raise exception 'Agreement not found' using errcode = '42501';
  end if;
  if v_b.engagement_type = 'one_time' or v_b.status <> 'confirmed' then
    raise exception 'Notice can only be given on an active employment agreement' using errcode = '55000';
  end if;
  select * into v_e from public.employment_details where booking_id = p_booking_id for update;
  if p_reason is null or char_length(btrim(p_reason)) < 5 then
    raise exception 'Please give a reason' using errcode = '22023';
  end if;
  if p_last_day is null or p_last_day < private.karachi_today() or p_last_day < v_e.start_date then
    raise exception 'The last working day cannot be in the past or before the start date' using errcode = '22023';
  end if;
  if v_e.end_date is not null and p_last_day > v_e.end_date then
    raise exception 'Notice cannot extend the agreement beyond its end date' using errcode = '22023';
  end if;

  update public.employment_details
  set end_date = p_last_day, terminated_by = v_uid, termination_reason = btrim(p_reason), notice_given_at = now()
  where booking_id = p_booking_id;
  update public.bookings
  set ends_at = (p_last_day + 1)::timestamp at time zone 'Asia/Karachi'
  where id = p_booking_id;

  perform private.notify(case when v_uid = v_b.customer_id then v_b.provider_id else v_b.customer_id end,
    'employment.notice', 'Notice given', 'The other party has given notice to end your agreement.',
    case when v_uid = v_b.customer_id then '/provider/bookings/' else '/customer/bookings/' end || p_booking_id);
end;
$$;
revoke all on function public.give_employment_notice(uuid, date, text) from public, anon;
grant execute on function public.give_employment_notice(uuid, date, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Housekeeping (server only): expire unanswered requests, complete finished
-- employment agreements.
-- -----------------------------------------------------------------------------
create or replace function public.expire_stale_bookings()
returns integer
language sql
security definer
set search_path = ''
as $$
  with expired as (
    update public.bookings set status = 'expired'
    where status = 'pending' and (starts_at <= now() or response_due_at <= now())
    returning 1
  ), finished as (
    update public.bookings set status = 'completed', completed_at = now()
    where status = 'confirmed' and engagement_type <> 'one_time' and ends_at is not null and ends_at <= now()
    returning 1
  )
  select ((select count(*) from expired) + (select count(*) from finished))::integer;
$$;
revoke all on function public.expire_stale_bookings() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('gharsathi-expire-bookings', '*/10 * * * *', 'select public.expire_stale_bookings()');
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Real-time availability: a public "calendar changed at" signal per provider.
-- Holds NO booking details; clients refetch get_provider_busy_periods.
-- -----------------------------------------------------------------------------
create table public.provider_calendar_signals (
  provider_id uuid primary key references public.provider_profiles (user_id) on delete cascade,
  changed_at  timestamptz not null default now()
);
alter table public.provider_calendar_signals enable row level security;
create policy "provider_calendar_signals: public read" on public.provider_calendar_signals
  for select to anon, authenticated
  using (private.is_provider_public(provider_id) or provider_id = (select auth.uid()));
revoke all on public.provider_calendar_signals from anon, authenticated;
grant select on public.provider_calendar_signals to anon, authenticated;

create function private.signal_calendar_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_provider uuid;
begin
  if tg_op = 'DELETE' then
    v_provider := old.provider_id;
  else
    v_provider := new.provider_id;
  end if;
  -- Pending/rejected booking changes never affect public availability.
  -- (Nested IFs: plpgsql does not short-circuit, and only bookings have status.)
  if tg_table_name = 'bookings' then
    if tg_op = 'INSERT' then
      if new.status <> 'confirmed' then
        return null;
      end if;
    elsif new.status <> 'confirmed' and old.status <> 'confirmed' then
      return null;
    end if;
  end if;
  insert into public.provider_calendar_signals (provider_id, changed_at)
  values (v_provider, now())
  on conflict (provider_id) do update set changed_at = excluded.changed_at;
  return null;
end;
$$;
revoke all on function private.signal_calendar_change() from public, anon, authenticated;

create trigger bookings_calendar_signal
  after insert or update of status, starts_at, ends_at on public.bookings
  for each row execute function private.signal_calendar_change();
create trigger availability_calendar_signal
  after insert or update or delete on public.availability
  for each row execute function private.signal_calendar_change();
create trigger time_off_calendar_signal
  after insert or update or delete on public.time_off
  for each row execute function private.signal_calendar_change();

do $$
declare
  t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['provider_calendar_signals', 'bookings', 'messages', 'notifications'] loop
      if not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime add table public.%I', t);
      end if;
    end loop;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Public: is a provider free for a one-off visit at this time? (yes/no only)
-- -----------------------------------------------------------------------------
create function public.is_provider_free(p_provider_id uuid, p_starts_at timestamptz, p_minutes integer)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_minutes between 15 and 1440
     and private.is_provider_public(p_provider_id)
     and p_starts_at > now()
     and private.within_availability(p_provider_id, p_starts_at, p_starts_at + make_interval(mins => p_minutes))
     and not private.overlaps_time_off(p_provider_id, tstzrange(p_starts_at, p_starts_at + make_interval(mins => p_minutes), '[)'))
     and not private.range_conflicts(p_provider_id, p_starts_at, p_starts_at + make_interval(mins => p_minutes));
$$;
revoke all on function public.is_provider_free(uuid, timestamptz, integer) from public;
grant execute on function public.is_provider_free(uuid, timestamptz, integer) to anon, authenticated;

-- ===================== 20261211000500_employment_jobs.sql =====================
-- =============================================================================
-- 15. Permanent and live-in domestic work: job posts, applications, offers and
-- employment agreements.
--
-- Flow
--   customer posts a job  ->  house helpers browse & apply  ->  customer
--   shortlists and makes an OFFER  ->  worker accepts or declines  ->  an
--   accepted offer IS the employment agreement (a confirmed booking with
--   employment_details), so the calendar guard of migrations 9/14 applies:
--   an active live-in or permanent agreement blocks conflicting hourly
--   bookings, and vice versa.
--
-- Privacy
--   * job_posts / job_applications are readable only by their owner(s) and
--     admins. Workers browse through list_open_jobs(), which returns only the
--     terms, the city and the typed town — never the employer's identity or
--     address. The exact address is revealed only by the existing rule on
--     bookings: after the worker ACCEPTS the offer.
--   * Employers see applicants through list_job_applicants(): display name,
--     photo, experience, rating and verification BOOLEANS only.
--   * Posting a job, applying and making offers all require a verified
--     identity. Every write goes through a SECURITY DEFINER function.
--   * Disputes use the existing reports table (booking_id of the agreement,
--     reason 'employment_terms').
-- =============================================================================

create type public.job_post_status as enum ('open', 'filled', 'closed');
create type public.job_application_status as enum (
  'applied', 'shortlisted', 'offered', 'hired', 'declined', 'not_selected', 'withdrawn'
);

create table public.job_posts (
  id                     uuid primary key default gen_random_uuid(),
  customer_id            uuid not null references auth.users (id) on delete cascade,
  title                  text not null check (char_length(title) between 5 and 100),
  category_ids           smallint[] not null check (cardinality(category_ids) between 1 and 6),
  engagement_type        public.engagement_type not null check (engagement_type in ('part_time', 'permanent', 'live_in')),
  monthly_salary_pkr     integer not null check (monthly_salary_pkr between 1000 and 1000000),
  city_id                smallint not null references public.cities (id),
  area_name              text not null check (char_length(area_name) between 2 and 80 and area_name = btrim(area_name)),
  working_days           smallint[] not null
                           check (cardinality(working_days) between 1 and 7
                                  and working_days <@ array[0, 1, 2, 3, 4, 5, 6]::smallint[]),
  weekly_holiday         smallint check (weekly_holiday between 0 and 6),
  daily_start_time       time,
  daily_end_time         time,
  accommodation_provided boolean not null default false,
  room_details           text check (char_length(room_details) <= 300),
  meals_provided         boolean not null default false,
  food_details           text check (char_length(food_details) <= 300),
  start_date             date not null,
  duration_months        smallint check (duration_months between 1 and 60),
  responsibilities       text not null check (char_length(responsibilities) between 20 and 2000),
  status                 public.job_post_status not null default 'open',
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check (weekly_holiday is null or not (weekly_holiday = any (working_days))),
  check ((daily_start_time is null) = (daily_end_time is null)),
  check (daily_end_time is null or daily_end_time > daily_start_time),
  check (engagement_type = 'live_in' or daily_start_time is not null),
  check (engagement_type <> 'live_in' or accommodation_provided)
);
create index job_posts_customer_idx on public.job_posts (customer_id, created_at desc);
create index job_posts_open_idx on public.job_posts (city_id, engagement_type, monthly_salary_pkr) where status = 'open';

create trigger job_posts_set_updated_at
  before update on public.job_posts
  for each row execute function private.set_updated_at();

create table public.job_applications (
  id                  uuid primary key default gen_random_uuid(),
  job_id              uuid not null references public.job_posts (id) on delete cascade,
  worker_id           uuid not null references public.provider_profiles (user_id) on delete cascade,
  cover_note          text check (char_length(cover_note) <= 1000),
  expected_salary_pkr integer check (expected_salary_pkr between 1000 and 1000000),
  status              public.job_application_status not null default 'applied',
  booking_id          uuid references public.bookings (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (job_id, worker_id)
);
create index job_applications_worker_idx on public.job_applications (worker_id, created_at desc);
create index job_applications_booking_idx on public.job_applications (booking_id);

create trigger job_applications_set_updated_at
  before update on public.job_applications
  for each row execute function private.set_updated_at();

alter table public.employment_details
  add column job_application_id uuid references public.job_applications (id) on delete set null;
create index employment_details_job_application_idx on public.employment_details (job_application_id);

-- -----------------------------------------------------------------------------
-- RLS: owners and admins only. No direct writes.
-- -----------------------------------------------------------------------------
alter table public.job_posts enable row level security;
alter table public.job_applications enable row level security;

create policy "job_posts: owner or admin read" on public.job_posts
  for select to authenticated
  using (customer_id = (select auth.uid()) or (select private.is_admin()));

create function private.owns_job(p_job_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.job_posts where id = p_job_id and customer_id = (select auth.uid()));
$$;
revoke all on function private.owns_job(uuid) from public, anon;
grant execute on function private.owns_job(uuid) to authenticated;

create policy "job_applications: worker, employer or admin read" on public.job_applications
  for select to authenticated
  using (worker_id = (select auth.uid()) or private.owns_job(job_id) or (select private.is_admin()));

revoke all on public.job_posts, public.job_applications from anon;
revoke insert, update, delete, truncate on public.job_posts, public.job_applications from authenticated;

-- -----------------------------------------------------------------------------
-- Customer: create or edit a job post.
-- -----------------------------------------------------------------------------
create function public.save_job_post(
  p_id                uuid,
  p_title             text,
  p_category_ids      smallint[],
  p_engagement_type   public.engagement_type,
  p_monthly_salary    integer,
  p_city_id           smallint,
  p_area_name         text,
  p_working_days      smallint[],
  p_weekly_holiday    smallint,
  p_daily_start_time  time,
  p_daily_end_time    time,
  p_accommodation     boolean,
  p_room_details      text,
  p_meals             boolean,
  p_food_details      text,
  p_start_date        date,
  p_duration_months   smallint,
  p_responsibilities  text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
  v_area text := nullif(regexp_replace(btrim(coalesce(p_area_name, '')), '\s+', ' ', 'g'), '');
begin
  perform private.assert_can_book(v_uid);
  if not private.user_has_any_role(v_uid, array['customer']::public.app_role[]) then
    raise exception 'Only customers can post jobs' using errcode = '42501';
  end if;
  if exists (
    select 1 from unnest(p_category_ids) c
    where not exists (select 1 from public.service_categories s
                      where s.id = c and s.is_active and not s.is_healthcare
                        and 'house_helper' = any (s.allowed_roles))
  ) then
    raise exception 'Choose household services only' using errcode = '22023';
  end if;
  if not exists (select 1 from public.cities where id = p_city_id and is_active) then
    raise exception 'Choose a city we serve' using errcode = '22023';
  end if;
  if p_start_date is null or p_start_date <= private.karachi_today() or p_start_date > private.karachi_today() + 180 then
    raise exception 'The start date must be within the next 180 days' using errcode = '22023';
  end if;

  if p_id is null then
    if (select count(*) from public.job_posts where customer_id = v_uid and status = 'open') >= 5 then
      raise exception 'You can have at most 5 open job posts' using errcode = '55000';
    end if;
    insert into public.job_posts (
      customer_id, title, category_ids, engagement_type, monthly_salary_pkr, city_id, area_name, working_days,
      weekly_holiday, daily_start_time, daily_end_time, accommodation_provided, room_details, meals_provided,
      food_details, start_date, duration_months, responsibilities
    ) values (
      v_uid, btrim(p_title), p_category_ids, p_engagement_type, p_monthly_salary, p_city_id, v_area, p_working_days,
      p_weekly_holiday, p_daily_start_time, p_daily_end_time, coalesce(p_accommodation, false),
      nullif(btrim(p_room_details), ''), coalesce(p_meals, false), nullif(btrim(p_food_details), ''),
      p_start_date, p_duration_months, btrim(p_responsibilities)
    )
    returning id into v_id;
    return v_id;
  end if;

  select id into v_id from public.job_posts where id = p_id and customer_id = v_uid and status = 'open' for update;
  if v_id is null then
    raise exception 'Job post not found or no longer open' using errcode = '42501';
  end if;
  if exists (select 1 from public.job_applications where job_id = p_id and status in ('offered', 'hired')) then
    raise exception 'Terms cannot change after an offer was made; close this post and create a new one' using errcode = '55000';
  end if;
  update public.job_posts set
    title = btrim(p_title), category_ids = p_category_ids, engagement_type = p_engagement_type,
    monthly_salary_pkr = p_monthly_salary, city_id = p_city_id, area_name = v_area, working_days = p_working_days,
    weekly_holiday = p_weekly_holiday, daily_start_time = p_daily_start_time, daily_end_time = p_daily_end_time,
    accommodation_provided = coalesce(p_accommodation, false), room_details = nullif(btrim(p_room_details), ''),
    meals_provided = coalesce(p_meals, false), food_details = nullif(btrim(p_food_details), ''),
    start_date = p_start_date, duration_months = p_duration_months, responsibilities = btrim(p_responsibilities)
  where id = p_id;
  return p_id;
end;
$$;
revoke all on function public.save_job_post(uuid, text, smallint[], public.engagement_type, integer, smallint, text,
  smallint[], smallint, time, time, boolean, text, boolean, text, date, smallint, text) from public, anon;
grant execute on function public.save_job_post(uuid, text, smallint[], public.engagement_type, integer, smallint, text,
  smallint[], smallint, time, time, boolean, text, boolean, text, date, smallint, text) to authenticated;

create function public.close_job_post(p_job_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.job_posts set status = 'closed'
  where id = p_job_id and customer_id = (select auth.uid()) and status = 'open';
  if not found then
    raise exception 'Job post not found or not open' using errcode = '42501';
  end if;
  update public.job_applications set status = 'not_selected'
  where job_id = p_job_id and status in ('applied', 'shortlisted');
end;
$$;
revoke all on function public.close_job_post(uuid) from public, anon;
grant execute on function public.close_job_post(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Workers: browse (terms + general location only) and apply.
-- -----------------------------------------------------------------------------
create function private.assert_house_helper(p_uid uuid)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_uid is null or not private.user_has_any_role(p_uid, array['house_helper']::public.app_role[]) then
    raise exception 'Only house helpers can use job listings' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.assert_house_helper(uuid) from public, anon, authenticated;

create function public.list_open_jobs(
  p_city_id         smallint default null,
  p_engagement_type public.engagement_type default null,
  p_category_id     smallint default null,
  p_min_salary      integer default null,
  p_limit           integer default 20,
  p_offset          integer default 0
)
returns table (
  id                     uuid,
  title                  text,
  category_ids           smallint[],
  engagement_type        public.engagement_type,
  monthly_salary_pkr     integer,
  city_name              text,
  area_name              text,
  working_days           smallint[],
  weekly_holiday         smallint,
  daily_start_time       time,
  daily_end_time         time,
  accommodation_provided boolean,
  room_details           text,
  meals_provided         boolean,
  food_details           text,
  start_date             date,
  duration_months        smallint,
  responsibilities       text,
  posted_at              timestamptz,
  my_application_status  public.job_application_status,
  total_count            bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  perform private.assert_house_helper(v_uid);
  return query
    select j.id, j.title, j.category_ids, j.engagement_type, j.monthly_salary_pkr, c.name, j.area_name,
           j.working_days, j.weekly_holiday, j.daily_start_time, j.daily_end_time, j.accommodation_provided,
           j.room_details, j.meals_provided, j.food_details, j.start_date, j.duration_months, j.responsibilities,
           j.created_at, a.status, count(*) over ()
    from public.job_posts j
    join public.cities c on c.id = j.city_id
    left join public.job_applications a on a.job_id = j.id and a.worker_id = v_uid
    where j.status = 'open' and j.start_date > private.karachi_today() and j.customer_id <> v_uid
      and private.is_active_account(j.customer_id)
      and (p_city_id is null or j.city_id = p_city_id)
      and (p_engagement_type is null or j.engagement_type = p_engagement_type)
      and (p_category_id is null or p_category_id = any (j.category_ids))
      and (p_min_salary is null or j.monthly_salary_pkr >= p_min_salary)
    order by j.created_at desc
    limit least(greatest(coalesce(p_limit, 20), 1), 50) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke all on function public.list_open_jobs(smallint, public.engagement_type, smallint, integer, integer, integer) from public, anon;
grant execute on function public.list_open_jobs(smallint, public.engagement_type, smallint, integer, integer, integer) to authenticated;

-- The worker's own applications with the job terms (works after a post closes).
create function public.list_my_job_applications()
returns table (
  application_id         uuid,
  status                 public.job_application_status,
  booking_id             uuid,
  applied_at             timestamptz,
  job_id                 uuid,
  title                  text,
  engagement_type        public.engagement_type,
  monthly_salary_pkr     integer,
  city_name              text,
  area_name              text,
  start_date             date,
  job_status             public.job_post_status
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.assert_house_helper((select auth.uid()));
  return query
    select a.id, a.status, a.booking_id, a.created_at, j.id, j.title, j.engagement_type, j.monthly_salary_pkr,
           c.name, j.area_name, j.start_date, j.status
    from public.job_applications a
    join public.job_posts j on j.id = a.job_id
    join public.cities c on c.id = j.city_id
    where a.worker_id = (select auth.uid())
    order by a.created_at desc;
end;
$$;
revoke all on function public.list_my_job_applications() from public, anon;
grant execute on function public.list_my_job_applications() to authenticated;

create function public.apply_to_job(p_job_id uuid, p_cover_note text default null, p_expected_salary integer default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_job public.job_posts;
  v_id uuid;
begin
  perform private.assert_house_helper(v_uid);
  if not private.is_active_account(v_uid) then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;
  if not private.is_identity_verified(v_uid) then
    raise exception 'Identity verification is required before applying' using errcode = 'GS001';
  end if;
  select * into v_job from public.job_posts where id = p_job_id;
  if v_job.id is null or v_job.status <> 'open' or v_job.start_date <= private.karachi_today() then
    raise exception 'This job is no longer open' using errcode = '55000';
  end if;
  if v_job.customer_id = v_uid then
    raise exception 'You cannot apply to your own job' using errcode = '22023';
  end if;
  if (select count(*) from public.job_applications
      where worker_id = v_uid and status in ('applied', 'shortlisted', 'offered')) >= 15 then
    raise exception 'You have too many open applications' using errcode = '55000';
  end if;

  insert into public.job_applications (job_id, worker_id, cover_note, expected_salary_pkr)
  values (p_job_id, v_uid, nullif(btrim(p_cover_note), ''), p_expected_salary)
  on conflict (job_id, worker_id) do update
    set status = 'applied', cover_note = excluded.cover_note, expected_salary_pkr = excluded.expected_salary_pkr
    where public.job_applications.status = 'withdrawn'
  returning id into v_id;
  if v_id is null then
    raise exception 'You have already applied to this job' using errcode = '23505';
  end if;

  perform private.notify(v_job.customer_id, 'job.application', 'New applicant',
    'Someone applied to your job post.', '/customer/jobs/' || p_job_id);
  return v_id;
end;
$$;
revoke all on function public.apply_to_job(uuid, text, integer) from public, anon;
grant execute on function public.apply_to_job(uuid, text, integer) to authenticated;

create function public.withdraw_job_application(p_application_id uuid)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  update public.job_applications set status = 'withdrawn'
  where id = p_application_id and worker_id = (select auth.uid()) and status in ('applied', 'shortlisted');
  if not found then
    raise exception 'Application not found, or an offer is pending (decline the offer instead)' using errcode = '55000';
  end if;
end;
$$;
revoke all on function public.withdraw_job_application(uuid) from public, anon;
grant execute on function public.withdraw_job_application(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Employer: review applicants, shortlist, make offers.
-- -----------------------------------------------------------------------------
create function public.list_job_applicants(p_job_id uuid)
returns table (
  application_id      uuid,
  worker_id           uuid,
  status              public.job_application_status,
  cover_note          text,
  expected_salary_pkr integer,
  applied_at          timestamptz,
  booking_id          uuid,
  display_name        text,
  avatar_path         text,
  headline            text,
  years_experience    smallint,
  rating_avg          numeric,
  rating_count        integer,
  identity_verified   boolean,
  police_verified     boolean,
  accepts_live_in     boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.owns_job(p_job_id) and not private.is_admin() then
    raise exception 'Job post not found' using errcode = '42501';
  end if;
  return query
    select a.id, a.worker_id, a.status, a.cover_note, a.expected_salary_pkr, a.created_at, a.booking_id,
           p.display_name, p.avatar_path, pp.headline, pp.years_experience, pp.rating_avg, pp.rating_count,
           private.is_identity_verified(a.worker_id), private.is_police_verified(a.worker_id), pp.accepts_live_in
    from public.job_applications a
    join public.profiles p on p.id = a.worker_id
    join public.provider_profiles pp on pp.user_id = a.worker_id
    where a.job_id = p_job_id and a.status <> 'withdrawn'
    order by a.created_at;
end;
$$;
revoke all on function public.list_job_applicants(uuid) from public, anon;
grant execute on function public.list_job_applicants(uuid) to authenticated;

create function public.set_job_application_status(p_application_id uuid, p_status public.job_application_status)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_a public.job_applications;
begin
  select * into v_a from public.job_applications where id = p_application_id for update;
  if v_a.id is null or not private.owns_job(v_a.job_id) then
    raise exception 'Application not found' using errcode = '42501';
  end if;
  if p_status not in ('applied', 'shortlisted', 'not_selected') or v_a.status not in ('applied', 'shortlisted') then
    raise exception 'Application cannot move from % to %', v_a.status, p_status using errcode = '55000';
  end if;
  update public.job_applications set status = p_status where id = p_application_id;
end;
$$;
revoke all on function public.set_job_application_status(uuid, public.job_application_status) from public, anon;
grant execute on function public.set_job_application_status(uuid, public.job_application_status) to authenticated;

-- An offer becomes a pending employment booking for the worker to accept.
create function public.make_job_offer(
  p_application_id uuid,
  p_address_id     uuid,
  p_monthly_salary integer default null,
  p_start_date     date default null,
  p_note           text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_a public.job_applications;
  v_j public.job_posts;
  v_address public.addresses;
  v_salary integer;
  v_start date;
  v_end date;
  v_booking uuid;
begin
  perform private.assert_can_book(v_uid);
  select * into v_a from public.job_applications where id = p_application_id for update;
  if v_a.id is null or not private.owns_job(v_a.job_id) then
    raise exception 'Application not found' using errcode = '42501';
  end if;
  select * into v_j from public.job_posts where id = v_a.job_id for update;
  if v_j.status <> 'open' then
    raise exception 'This job post is no longer open' using errcode = '55000';
  end if;
  if v_a.status not in ('applied', 'shortlisted') then
    raise exception 'An offer cannot be made to this applicant (%)', v_a.status using errcode = '55000';
  end if;
  if not private.is_identity_verified(v_a.worker_id) or not private.is_active_account(v_a.worker_id) then
    raise exception 'This applicant is not currently verified' using errcode = 'GS001';
  end if;

  v_salary := coalesce(p_monthly_salary, v_j.monthly_salary_pkr);
  if v_salary not between 1000 and 1000000 then
    raise exception 'Enter a monthly salary between 1,000 and 1,000,000 PKR' using errcode = '22023';
  end if;
  v_start := coalesce(p_start_date, v_j.start_date);
  if v_start <= private.karachi_today() or v_start > private.karachi_today() + 180 then
    raise exception 'The start date must be within the next 180 days' using errcode = '22023';
  end if;
  v_end := case when v_j.duration_months is null then null
                else (v_start + make_interval(months => v_j.duration_months))::date - 1 end;

  select * into v_address from public.addresses where id = p_address_id and user_id = v_uid;
  if v_address.id is null then
    raise exception 'Address not found' using errcode = '42501';
  end if;

  insert into public.bookings (
    customer_id, provider_id, service_id, category_id, engagement_type, pricing_unit,
    unit_price_pkr, quantity, total_price_pkr, starts_at, ends_at, address_id, area_id, customer_note,
    response_due_at
  ) values (
    v_uid, v_a.worker_id, null, v_j.category_ids[1], v_j.engagement_type, 'monthly',
    v_salary, 1, v_salary, v_start::timestamp at time zone 'Asia/Karachi',
    case when v_end is null then null else (v_end + 1)::timestamp at time zone 'Asia/Karachi' end,
    v_address.id, v_address.area_id, nullif(btrim(p_note), ''), now() + interval '7 days'
  )
  returning id into v_booking;

  insert into public.employment_details (
    booking_id, start_date, end_date, working_days, daily_start_time, daily_end_time, monthly_salary_pkr,
    accommodation_provided, meals_provided, duties, weekly_holiday, room_details, food_details, job_application_id
  ) values (
    v_booking, v_start, v_end, v_j.working_days, v_j.daily_start_time, v_j.daily_end_time, v_salary,
    v_j.accommodation_provided, v_j.meals_provided, v_j.responsibilities, v_j.weekly_holiday,
    v_j.room_details, v_j.food_details, v_a.id
  );

  update public.job_applications set status = 'offered', booking_id = v_booking where id = v_a.id;
  perform private.notify(v_a.worker_id, 'job.offer', 'You have a job offer',
    'A family offered you a job. Review the terms and accept or decline.', '/provider/bookings/' || v_booking);
  return v_booking;
end;
$$;
revoke all on function public.make_job_offer(uuid, uuid, integer, date, text) from public, anon;
grant execute on function public.make_job_offer(uuid, uuid, integer, date, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Keep applications and posts in step with the offer booking, whichever RPC
-- changed it (respond_to_booking, cancel_booking, expiry, auto-rejection).
-- -----------------------------------------------------------------------------
create function private.sync_job_application()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_app public.job_applications;
begin
  select a.* into v_app
  from public.employment_details e
  join public.job_applications a on a.id = e.job_application_id
  where e.booking_id = new.id;
  if v_app.id is null then
    return null;
  end if;

  if new.status = 'confirmed' then
    update public.job_applications set status = 'hired' where id = v_app.id;
    update public.job_posts set status = 'filled' where id = v_app.job_id and status = 'open';
    update public.job_applications set status = 'not_selected'
    where job_id = v_app.job_id and id <> v_app.id and status in ('applied', 'shortlisted');
    -- Other open offers for the same post are withdrawn by the employer.
    update public.bookings b
    set status = 'cancelled', cancelled_at = now(), cancelled_by = new.customer_id,
        cancellation_reason = 'The position has been filled.'
    from public.employment_details e
    join public.job_applications a on a.id = e.job_application_id
    where e.booking_id = b.id and a.job_id = v_app.job_id and b.id <> new.id and b.status = 'pending';
  elsif old.status = 'pending' and new.status in ('rejected', 'expired') then
    update public.job_applications set status = 'declined' where id = v_app.id;
  elsif old.status = 'pending' and new.status = 'cancelled' then
    update public.job_applications
    set status = case when new.cancelled_by = new.provider_id then 'declined' else 'not_selected' end::public.job_application_status
    where id = v_app.id;
  end if;
  return null;
end;
$$;
revoke all on function private.sync_job_application() from public, anon, authenticated;

create trigger bookings_sync_job_application
  after update of status on public.bookings
  for each row when (old.status is distinct from new.status)
  execute function private.sync_job_application();

-- ===================== 20261211000600_marketplace.sql =====================
-- =============================================================================
-- 16. Marketplace search and public provider location.
--
--   * profiles.area_name: the typed town shown as a provider's GENERAL
--     location (never the home address, which stays in addresses).
--   * search_providers(): one SECURITY DEFINER search over PUBLIC providers
--     only (listed + identity-verified + active). It returns display-safe
--     fields and verification BOOLEANS; never CNIC data, addresses, documents,
--     registration numbers or contact details. Prices come only from services
--     that pass the listing gate right now, so an unverified nurse can never
--     appear with a nursing price.
-- =============================================================================

alter table public.profiles
  add column area_name text check (char_length(area_name) between 2 and 80 and area_name = btrim(area_name));
grant select (area_name) on public.profiles to anon, authenticated;
grant update (area_name) on public.profiles to authenticated;

create function private.normalize_profile_area()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.area_name is not null then
    new.area_name := nullif(regexp_replace(btrim(new.area_name), '\s+', ' ', 'g'), '');
  end if;
  return new;
end;
$$;
revoke all on function private.normalize_profile_area() from public, anon, authenticated;

create trigger profiles_normalize_area
  before insert or update of area_name on public.profiles
  for each row execute function private.normalize_profile_area();

-- Backfill from the old fixed area list (no data is removed).
update public.profiles p set area_name = a.name
from public.areas a
where a.id = p.area_id and p.area_name is null;

-- -----------------------------------------------------------------------------
-- Search
-- p_section: 'house_helper' | 'nurse' | 'physiotherapist' | 'elderly_care' | null
-- p_sort:    'rating' (default) | 'price' | 'experience'
-- -----------------------------------------------------------------------------
create function public.search_providers(
  p_section          text default null,
  p_city_id          smallint default null,
  p_area             text default null,
  p_category_slug    text default null,
  p_pricing_unit     public.pricing_unit default null,
  p_min_price        integer default null,
  p_max_price        integer default null,
  p_min_experience   smallint default null,
  p_police_verified  boolean default null,
  p_qualified        boolean default null,
  p_min_rating       numeric default null,
  p_available_at     timestamptz default null,
  p_duration_minutes integer default 60,
  p_live_in          boolean default null,
  p_permanent        boolean default null,
  p_sort             text default 'rating',
  p_limit            integer default 20,
  p_offset           integer default 0
)
returns table (
  provider_id         uuid,
  display_name        text,
  avatar_path         text,
  city_name           text,
  area_name           text,
  headline            text,
  years_experience    smallint,
  rating_avg          numeric,
  rating_count        integer,
  roles               public.app_role[],
  category_slugs      text[],
  min_price_pkr       integer,
  min_price_unit      public.pricing_unit,
  identity_verified   boolean,
  police_verified     boolean,
  qualified           boolean,
  accepts_live_in     boolean,
  accepts_permanent   boolean,
  total_count         bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_section is not null and p_section not in ('house_helper', 'nurse', 'physiotherapist', 'elderly_care') then
    raise exception 'Unknown marketplace section' using errcode = '22023';
  end if;
  if p_sort not in ('rating', 'price', 'experience') then
    raise exception 'Unknown sort order' using errcode = '22023';
  end if;
  if p_available_at is not null and (p_duration_minutes is null or p_duration_minutes not between 15 and 1440) then
    raise exception 'Duration must be between 15 minutes and 24 hours' using errcode = '22023';
  end if;

  return query
  with pub as (
    select pp.user_id, pp.headline, pp.years_experience, pp.rating_avg, pp.rating_count,
           pp.accepts_live_in, pp.accepts_permanent, p.display_name, p.avatar_path, p.city_id, p.area_name
    from public.provider_profiles pp
    join public.profiles p on p.id = pp.user_id
    where private.is_provider_public(pp.user_id)
  ),
  svc as (
    select s.provider_id, s.price_pkr, s.pricing_unit, c.slug
    from public.provider_services s
    join public.service_categories c on c.id = s.category_id
    where s.is_active and private.can_offer_category(s.provider_id, s.category_id)
  ),
  creds as (
    select cr.provider_id, bool_or(true) as qualified,
           array_agg(distinct sp) filter (where sp is not null) as specialties
    from public.professional_credentials cr
    left join lateral unnest(cr.specialties) sp on true
    where cr.status = 'verified' and (cr.expires_on is null or cr.expires_on >= private.karachi_today())
      and cr.credential_type in ('nursing_degree', 'nursing_registration', 'physiotherapy_degree', 'physiotherapy_registration')
    group by cr.provider_id
  ),
  rows as (
    select pub.*,
           array(select ur.role from public.user_roles ur
                 where ur.user_id = pub.user_id and ur.role in ('house_helper', 'nurse', 'physiotherapist')
                 order by ur.role) as roles,
           array(select distinct svc.slug from svc where svc.provider_id = pub.user_id order by 1) as slugs,
           (select min(svc.price_pkr) from svc
            where svc.provider_id = pub.user_id
              and (p_pricing_unit is null or svc.pricing_unit = p_pricing_unit)
              and (p_category_slug is null or svc.slug = p_category_slug)) as min_price,
           (select svc.pricing_unit from svc
            where svc.provider_id = pub.user_id
              and (p_pricing_unit is null or svc.pricing_unit = p_pricing_unit)
              and (p_category_slug is null or svc.slug = p_category_slug)
            order by svc.price_pkr limit 1) as min_unit,
           private.is_police_verified(pub.user_id) as police,
           coalesce(creds.qualified, false) as qualified,
           coalesce(creds.specialties, '{}') as specialties
    from pub
    left join creds on creds.provider_id = pub.user_id
  )
  select r.user_id, r.display_name, r.avatar_path, ci.name, r.area_name, r.headline, r.years_experience,
         r.rating_avg, r.rating_count, r.roles, r.slugs, r.min_price, r.min_unit,
         true, r.police, r.qualified, r.accepts_live_in, r.accepts_permanent, count(*) over ()
  from rows r
  left join public.cities ci on ci.id = r.city_id
  where cardinality(r.slugs) > 0
    and (p_section is null
         or (p_section = 'house_helper' and 'house_helper' = any (r.roles))
         or (p_section = 'nurse' and 'nurse' = any (r.roles) and 'nursing' = any (r.slugs))
         or (p_section = 'physiotherapist' and 'physiotherapist' = any (r.roles) and 'physiotherapy' = any (r.slugs))
         or (p_section = 'elderly_care' and ('elderly-assistance' = any (r.slugs)
                                             or r.specialties && array['elderly-care', 'geriatric-rehab'])))
    and (p_city_id is null or r.city_id = p_city_id)
    and (p_area is null or btrim(p_area) = '' or r.area_name ilike '%' || btrim(p_area) || '%')
    and (p_category_slug is null or p_category_slug = any (r.slugs))
    and (p_pricing_unit is null or r.min_price is not null)
    and (p_min_price is null or r.min_price >= p_min_price)
    and (p_max_price is null or r.min_price <= p_max_price)
    and (p_min_experience is null or r.years_experience >= p_min_experience)
    and (p_police_verified is not true or r.police)
    and (p_qualified is not true or r.qualified)
    and (p_min_rating is null or (r.rating_count > 0 and r.rating_avg >= p_min_rating))
    and (p_live_in is not true or r.accepts_live_in)
    and (p_permanent is not true or r.accepts_permanent)
    and (p_available_at is null or (
          p_available_at > now()
          and private.within_availability(r.user_id, p_available_at, p_available_at + make_interval(mins => p_duration_minutes))
          and not private.overlaps_time_off(r.user_id, tstzrange(p_available_at, p_available_at + make_interval(mins => p_duration_minutes), '[)'))
          and not private.range_conflicts(r.user_id, p_available_at, p_available_at + make_interval(mins => p_duration_minutes))))
  order by
    case when p_sort = 'price' then r.min_price end asc nulls last,
    case when p_sort = 'experience' then r.years_experience end desc,
    r.rating_avg desc, r.rating_count desc, r.display_name
  limit least(greatest(coalesce(p_limit, 20), 1), 50) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke all on function public.search_providers(text, smallint, text, text, public.pricing_unit, integer, integer, smallint,
  boolean, boolean, numeric, timestamptz, integer, boolean, boolean, text, integer, integer) from public;
grant execute on function public.search_providers(text, smallint, text, text, public.pricing_unit, integer, integer, smallint,
  boolean, boolean, numeric, timestamptz, integer, boolean, boolean, text, integer, integer) to anon, authenticated;

-- Record these migrations in Supabase's migration history.
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261211000400', 'booking_engine'),
  ('20261211000500', 'employment_jobs'),
  ('20261211000600', 'marketplace')
on conflict (version) do nothing;
