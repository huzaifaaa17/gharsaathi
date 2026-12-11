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
