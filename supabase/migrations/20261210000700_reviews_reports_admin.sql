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
