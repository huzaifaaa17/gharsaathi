-- GharSaathi: apply to the HOSTED project via Dashboard > SQL Editor (one run). Requires part 5.
-- Safety, notifications and review moderation. Adds one table (user_blocks), columns,
-- functions, triggers and one pg_cron job. No existing row is changed or deleted.
-- The SQL Editor may warn about a destructive operation. That warning is about:
--   * DROP POLICY "reports: file own", recreated straight away with one extra condition
--     (reports may now also be about a review);
--   * DROP CONSTRAINT on reports (the "must be about something" check), recreated straight
--     away so that a review alone is also enough.
-- No table, row or file is dropped.

-- =============================================================================
-- 20. Safety, notifications and review moderation.
--
--   * user_blocks: a person can block another person. While a block exists in
--     EITHER direction the two cannot start a conversation, send messages,
--     create bookings or job applications with each other. Enforced by
--     BEFORE INSERT triggers, so every path (RPC or direct insert) is covered.
--     Only the blocker (and admins, for safety investigations) can see a
--     block; the blocked person is never told who blocked them.
--   * Notifications for decisions that did not notify before: professional
--     qualifications, police verification, report updates, review moderation
--     and provider replies. Admins are notified of new reports.
--   * Appointment reminders: a pg_cron job notifies both sides about confirmed
--     bookings starting in the next 24 hours (once per booking start time).
--   * Reviews: providers can publicly reply to a review on their profile.
--     Reviews can be reported (reports.review_id) for admin moderation.
--
-- Additive only: no rows are deleted or rewritten.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- User blocks
-- -----------------------------------------------------------------------------
create table public.user_blocks (
  blocker_id uuid not null references auth.users (id) on delete cascade,
  blocked_id uuid not null references auth.users (id) on delete cascade,
  reason     text check (char_length(reason) <= 500),
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index user_blocks_blocked_idx on public.user_blocks (blocked_id);

alter table public.user_blocks enable row level security;
create policy "user_blocks: blocker or admin read" on public.user_blocks
  for select to authenticated
  using (blocker_id = (select auth.uid()) or (select private.is_admin()));
-- Writes only through block_user / unblock_user.
revoke all on public.user_blocks from anon;
revoke insert, update, delete, truncate on public.user_blocks from authenticated;
grant select on public.user_blocks to authenticated;

-- True when either user has blocked the other. Definer: the blocked side
-- cannot read the row, but the guard still has to see it.
create function private.is_blocked_between(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_blocks
    where (blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a)
  );
$$;
revoke all on function private.is_blocked_between(uuid, uuid) from public, anon;
grant execute on function private.is_blocked_between(uuid, uuid) to authenticated;

create function public.block_user(p_user_id uuid, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_user_id is null or p_user_id = v_uid then
    raise exception 'You cannot block yourself' using errcode = '22023';
  end if;
  if not exists (select 1 from public.profiles where id = p_user_id) then
    raise exception 'User not found' using errcode = 'P0002';
  end if;
  if p_reason is not null and char_length(p_reason) > 500 then
    raise exception 'Reason is too long' using errcode = '22023';
  end if;
  insert into public.user_blocks (blocker_id, blocked_id, reason)
  values (v_uid, p_user_id, nullif(btrim(p_reason), ''))
  on conflict (blocker_id, blocked_id) do nothing;
end;
$$;
revoke all on function public.block_user(uuid, text) from public, anon;
grant execute on function public.block_user(uuid, text) to authenticated;

create function public.unblock_user(p_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.user_blocks where blocker_id = (select auth.uid()) and blocked_id = p_user_id;
$$;
revoke all on function public.unblock_user(uuid) from public, anon;
grant execute on function public.unblock_user(uuid) to authenticated;

-- The caller's own block list with display names (the blocked person may no
-- longer be readable through profile policies). Never returns other users' blocks.
create function public.get_my_blocks()
returns table (user_id uuid, display_name text, blocked_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select b.blocked_id, coalesce(p.display_name, 'Former user'), b.created_at
  from public.user_blocks b
  left join public.profiles p on p.id = b.blocked_id
  where b.blocker_id = (select auth.uid())
  order by b.created_at desc;
$$;
revoke all on function public.get_my_blocks() from public, anon;
grant execute on function public.get_my_blocks() to authenticated;

-- Whether the signed-in user may contact p_other (no block either way).
-- Returns only a boolean, never who blocked whom.
create function public.can_contact(p_other uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null and not private.is_blocked_between((select auth.uid()), p_other);
$$;
revoke all on function public.can_contact(uuid) from public, anon;
grant execute on function public.can_contact(uuid) to authenticated;

-- Guards ------------------------------------------------------------------------
create function private.guard_conversation_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_blocked_between(new.customer_id, new.provider_id) then
    raise exception 'You cannot contact this person' using errcode = 'GS005';
  end if;
  return new;
end;
$$;
create trigger conversations_block_guard
  before insert on public.conversations
  for each row execute function private.guard_conversation_block();

create function private.guard_message_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_c public.conversations;
begin
  select * into v_c from public.conversations where id = new.conversation_id;
  if v_c.id is not null and private.is_blocked_between(v_c.customer_id, v_c.provider_id) then
    raise exception 'You cannot send messages in this conversation' using errcode = 'GS005';
  end if;
  return new;
end;
$$;
create trigger messages_block_guard
  before insert on public.messages
  for each row execute function private.guard_message_block();

create function private.guard_booking_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_blocked_between(new.customer_id, new.provider_id) then
    raise exception 'You cannot book this person' using errcode = 'GS005';
  end if;
  return new;
end;
$$;
create trigger bookings_block_guard
  before insert on public.bookings
  for each row execute function private.guard_booking_block();

create function private.guard_job_application_block()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if private.is_blocked_between(new.worker_id, (select customer_id from public.job_posts where id = new.job_id)) then
    raise exception 'You cannot apply to this job' using errcode = 'GS005';
  end if;
  return new;
end;
$$;
create trigger job_applications_block_guard
  before insert on public.job_applications
  for each row execute function private.guard_job_application_block();

revoke all on function private.guard_conversation_block() from public, anon, authenticated;
revoke all on function private.guard_message_block() from public, anon, authenticated;
revoke all on function private.guard_booking_block() from public, anon, authenticated;
revoke all on function private.guard_job_application_block() from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Verification notifications (qualifications, police)
-- -----------------------------------------------------------------------------
create function private.notify_credential_decision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'verified' then
      perform private.notify(new.provider_id, 'credential.verified', 'Qualification approved',
        left('Your qualification “' || new.title || '” was approved and can now appear on your profile.', 500), '/account/credentials');
    elsif new.status = 'rejected' then
      perform private.notify(new.provider_id, 'credential.rejected', 'Qualification not approved',
        left('Your qualification “' || new.title || '” was not approved. Open your qualifications page for details.', 500), '/account/credentials');
    elsif new.status = 'resubmission_required' then
      perform private.notify(new.provider_id, 'credential.resubmission_required', 'Qualification needs changes',
        left('Please update and resubmit “' || new.title || '”.', 500), '/account/credentials');
    end if;
  end if;
  return null;
end;
$$;
revoke all on function private.notify_credential_decision() from public, anon, authenticated;
create trigger professional_credentials_notify
  after update of status on public.professional_credentials
  for each row execute function private.notify_credential_decision();

create function private.notify_police_decision()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status is distinct from old.status then
    if new.status = 'completed' then
      perform private.notify(new.provider_id, 'police.completed', 'Police verification confirmed',
        'Our team confirmed your police character certificate with the issuing authority.', '/account/police');
    elsif new.status = 'rejected' then
      perform private.notify(new.provider_id, 'police.rejected', 'Police certificate not accepted',
        'The document you uploaded could not be accepted. Open your police verification page for details.', '/account/police');
    end if;
  end if;
  return null;
end;
$$;
revoke all on function private.notify_police_decision() from public, anon, authenticated;
create trigger police_verifications_notify
  after update of status on public.police_verifications
  for each row execute function private.notify_police_decision();

-- -----------------------------------------------------------------------------
-- Reports: review reports, reporter + admin notifications
-- -----------------------------------------------------------------------------
alter table public.reports
  add column review_id uuid references public.reviews (id) on delete set null;
create index reports_review_idx on public.reports (review_id);

-- Replace the "must be about something" check so a review alone is enough.
do $$
declare
  v_name text;
begin
  select conname into v_name from pg_constraint
  where conrelid = 'public.reports'::regclass and contype = 'c'
    and pg_get_constraintdef(oid) like '%reported_user_id IS NOT NULL%booking_id IS NOT NULL%message_id IS NOT NULL%';
  if v_name is not null then
    execute format('alter table public.reports drop constraint %I', v_name);
  end if;
end;
$$;
alter table public.reports add constraint reports_has_subject check (
  reported_user_id is not null or booking_id is not null or message_id is not null or review_id is not null);

-- A review can be reported by anyone who can see it.
create function private.can_see_review(p_review_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.reviews r
    where r.id = p_review_id
      and ((not r.is_hidden and private.is_provider_public(r.provider_id))
           or (select auth.uid()) in (r.customer_id, r.provider_id))
  );
$$;
revoke all on function private.can_see_review(uuid) from public, anon;
grant execute on function private.can_see_review(uuid) to authenticated;

drop policy "reports: file own" on public.reports;
create policy "reports: file own" on public.reports
  for insert to authenticated
  with check (
    reporter_id = (select auth.uid())
    and status = 'open'
    and (booking_id is null or private.is_booking_participant(booking_id))
    and (message_id is null or private.is_conversation_participant(private.message_conversation(message_id)))
    and (review_id is null or private.can_see_review(review_id))
  );
grant insert (review_id) on public.reports to authenticated;

create function private.notify_report_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid;
begin
  if tg_op = 'INSERT' then
    for v_admin in select user_id from public.user_roles where role = 'admin' and user_id <> new.reporter_id loop
      perform private.notify(v_admin, 'report.new', 'New safety report',
        'A user filed a report that needs review.', '/admin/reports/' || new.id);
    end loop;
  elsif new.status is distinct from old.status then
    perform private.notify(new.reporter_id, 'report.updated', 'Update on your report',
      case new.status
        when 'in_review' then 'Our team is reviewing your report.'
        when 'resolved'  then 'Your report was resolved. Thank you for helping keep GharSaathi safe.'
        when 'dismissed' then 'Your report was closed. Contact us if the problem continues.'
        else 'The status of your report changed.'
      end, '/account/safety');
  end if;
  return null;
end;
$$;
revoke all on function private.notify_report_change() from public, anon, authenticated;
create trigger reports_notify
  after insert or update of status on public.reports
  for each row execute function private.notify_report_change();

-- -----------------------------------------------------------------------------
-- Reviews: provider reply + moderation notifications
-- -----------------------------------------------------------------------------
alter table public.reviews
  add column provider_reply      text check (char_length(provider_reply) <= 1000),
  add column provider_replied_at timestamptz;

create function public.reply_to_review(p_review_id uuid, p_reply text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_r public.reviews;
  v_reply text := nullif(btrim(p_reply), '');
begin
  select * into v_r from public.reviews where id = p_review_id for update;
  if v_r.id is null or v_r.provider_id is distinct from v_uid then
    raise exception 'Review not found' using errcode = 'P0002';
  end if;
  if not private.is_active_account(v_uid) then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;
  if v_r.is_hidden then
    raise exception 'This review was hidden by our team and cannot be replied to' using errcode = '55000';
  end if;
  if v_reply is not null and char_length(v_reply) > 1000 then
    raise exception 'Reply is too long (1000 characters at most)' using errcode = '22023';
  end if;
  if v_reply is not null and private.contains_cnic_number(v_reply) then
    raise exception 'Do not share CNIC numbers in replies' using errcode = '22023';
  end if;

  update public.reviews
  set provider_reply = v_reply, provider_replied_at = case when v_reply is null then null else now() end
  where id = p_review_id;

  if v_reply is not null and v_r.provider_reply is null then
    perform private.notify(v_r.customer_id, 'review.reply', 'The provider replied to your review',
      'Read the reply on your reviews page.', '/customer/reviews');
  end if;
end;
$$;
revoke all on function public.reply_to_review(uuid, text) from public, anon;
grant execute on function public.reply_to_review(uuid, text) to authenticated;

create function private.notify_review_moderation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_hidden and not old.is_hidden then
    perform private.notify(new.customer_id, 'review.hidden', 'Your review was hidden',
      'A moderator hid your review because it did not follow our review guidelines.', '/customer/reviews');
  elsif old.is_hidden and not new.is_hidden then
    perform private.notify(new.customer_id, 'review.restored', 'Your review is visible again',
      'A moderator restored your review.', '/customer/reviews');
  end if;
  return null;
end;
$$;
revoke all on function private.notify_review_moderation() from public, anon, authenticated;
create trigger reviews_notify_moderation
  after update of is_hidden on public.reviews
  for each row execute function private.notify_review_moderation();

-- -----------------------------------------------------------------------------
-- Appointment reminders
-- -----------------------------------------------------------------------------
alter table public.bookings add column reminder_sent_at timestamptz;
create index bookings_reminder_due_idx on public.bookings (starts_at)
  where status = 'confirmed' and reminder_sent_at is null;

-- A rescheduled booking gets a fresh reminder.
create function private.reset_booking_reminder()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.starts_at is distinct from old.starts_at then
    new.reminder_sent_at := null;
  end if;
  return new;
end;
$$;
revoke all on function private.reset_booking_reminder() from public, anon, authenticated;
create trigger bookings_reset_reminder
  before update of starts_at on public.bookings
  for each row execute function private.reset_booking_reminder();

-- Called by pg_cron. Not callable by clients.
create function public.send_booking_reminders()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_b record;
  v_n integer := 0;
  v_when text;
begin
  for v_b in
    update public.bookings b
    set reminder_sent_at = now()
    where b.status = 'confirmed'
      and b.reminder_sent_at is null
      and b.starts_at > now()
      and b.starts_at <= now() + interval '24 hours'
    returning b.id, b.customer_id, b.provider_id, b.starts_at
  loop
    v_when := to_char(v_b.starts_at at time zone 'Asia/Karachi', 'Dy DD Mon, HH12:MI AM');
    perform private.notify(v_b.customer_id, 'booking.reminder', 'Upcoming booking',
      'Reminder: your booking starts ' || v_when || ' (Pakistan time).', '/customer/bookings/' || v_b.id);
    perform private.notify(v_b.provider_id, 'booking.reminder', 'Upcoming appointment',
      'Reminder: your appointment starts ' || v_when || ' (Pakistan time).', '/provider/bookings/' || v_b.id);
    v_n := v_n + 1;
  end loop;
  return v_n;
end;
$$;
revoke all on function public.send_booking_reminders() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('gharsathi-booking-reminders', '*/15 * * * *', 'select public.send_booking_reminders()');
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- Notifications: allow "mark all read" in one statement (owner policy already
-- restricts rows); index for the unread badge.
-- -----------------------------------------------------------------------------
create index if not exists notifications_unread_idx on public.notifications (user_id) where read_at is null;

insert into supabase_migrations.schema_migrations (version, name) values
  ('20261211001000', 'safety_notifications_reviews')
on conflict (version) do nothing;
