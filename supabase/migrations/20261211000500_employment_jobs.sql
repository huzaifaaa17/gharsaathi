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
