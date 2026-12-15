-- GharSaathi: apply to the HOSTED project via Dashboard > SQL Editor (one run). Requires part 8.
-- Timed suspensions (with a login ban for the same period), a "Suspended account" / "Deleted account"
-- status other users can see, and admin account deletion. Adds one column (profiles.suspended_until),
-- one Storage policy and the functions below; replaces admin_set_suspended and admin_list_users with
-- new versions, and moves the erasure in delete_my_account into a shared function (same behaviour).
-- No existing data is changed. Safe to run once only: it stops with an error (and changes nothing)
-- if already applied.
-- The SQL Editor may warn about a destructive operation: that is the code INSIDE the account
-- deletion functions and the two "drop function" lines that replace old versions. Running this
-- file deletes no data.

-- ===================== 20261216000100_timed_suspension_and_admin_delete.sql =====================
-- =============================================================================
-- 23. Timed suspension, visible account status and admin account deletion.
--
-- Suspension
--   * profiles.suspended_until: when a suspension ends by itself (null = until
--     an admin reinstates). A suspension counts only while it is running, so
--     nothing has to be cleaned up when it ends.
--   * admin_set_suspended() gains p_until. Suspending also bans the login in
--     Supabase Auth for the same period (auth.users.banned_until) and revokes
--     every session; reinstating lifts the ban.
--
-- Visible status
--   * Signed-in users can read deleted_at and suspended_until of the profiles
--     they may already read (their own, booking and chat counterparts, public
--     providers), so the app can label "Suspended account" / "Deleted account".
--     The suspension REASON stays admin-only. deleted_at was meant to be
--     readable already (the chat used it) but was never granted.
--   * public.get_account_status(): 'suspended' / 'deleted' for a provider
--     account, so a provider's profile page can say so instead of "not found".
--     Returns null for anyone else; no dates, no reasons.
--
-- Admin deletion (admin_delete_account)
--   * Same erasure as self-deletion (migration 22), moved into
--     private.erase_account() and shared by both. Personal data is erased;
--     shared history (bookings, chats, reviews, reports, audit logs) is kept
--     and shown as "Deleted user".
--   * Admin-only, audited, reason required, the account's display name must be
--     typed to confirm. Refused for the admin's own account, for other admins
--     (remove the admin role first) and for accounts already deleted.
--   * Unfinished work is closed first: pending / confirmed bookings are
--     cancelled ("Cancelled by GharSaathi") and both sides notified, open job
--     posts are closed and active applications withdrawn.
--   * Storage files cannot be deleted from SQL: the function returns them and
--     the server removes them. A new Storage policy lets an admin delete files
--     only in the folders of accounts that are already deleted.
--
-- No existing data is changed or removed by this migration.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Timed suspension
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column suspended_until timestamptz,
  add constraint profiles_suspended_until_needs_start
    check (suspended_until is null or suspended_at is not null);

comment on column public.profiles.suspended_until is
  'End of a timed suspension (null with suspended_at set = until an admin reinstates).';

-- Whether an account is suspended right now.
create function private.is_suspended(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = p_user_id
      and suspended_at is not null
      and (suspended_until is null or suspended_until > now())
  );
$$;
revoke all on function private.is_suspended(uuid) from public;
grant execute on function private.is_suspended(uuid) to anon, authenticated;

-- Same contract as before; a suspension that has ended no longer counts.
create or replace function private.is_active_account(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = p_user_id
      and (suspended_at is null or suspended_until <= now())
  );
$$;

create or replace function private.is_provider_public(p_user_id uuid)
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
      and (p.suspended_at is null or p.suspended_until <= now())
      and private.is_identity_verified(p_user_id)
      and private.user_has_any_role(p_user_id, array['house_helper', 'nurse', 'physiotherapist']::public.app_role[])
  );
$$;

-- The old three-argument version is replaced (not overloaded).
drop function public.admin_set_suspended(uuid, boolean, text);

create function public.admin_set_suspended(
  p_user_id uuid,
  p_suspend boolean,
  p_reason  text,
  p_until   timestamptz default null   -- null = until reinstated
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.profiles;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_user_id = (select auth.uid()) then
    raise exception 'Admins cannot suspend themselves' using errcode = '42501';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) < 5 then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  if p_suspend and p_until is not null
     and (p_until <= now() + interval '1 minute' or p_until > now() + interval '5 years') then
    raise exception 'The suspension end must be in the future and within 5 years' using errcode = '22023';
  end if;

  select * into v_old from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;
  if v_old.deleted_at is not null then
    raise exception 'This account has been deleted' using errcode = '55000';
  end if;

  update public.profiles
  set suspended_at      = case when p_suspend then now() end,
      suspended_until   = case when p_suspend then p_until end,
      suspension_reason = case when p_suspend then btrim(p_reason) end
  where id = p_user_id;

  -- The login follows the suspension: Supabase Auth refuses sign-in and token
  -- refresh while banned_until is in the future, and lifts it by itself.
  update auth.users
  set banned_until = case when p_suspend then coalesce(p_until, 'infinity'::timestamptz) end
  where id = p_user_id;
  if p_suspend then
    delete from auth.sessions where user_id = p_user_id;
    delete from auth.refresh_tokens where user_id = p_user_id::text;
  end if;

  perform private.log_admin_action(
    case when p_suspend then 'user.suspend' else 'user.reinstate' end,
    'profiles', p_user_id::text,
    jsonb_build_object('suspended_at', v_old.suspended_at, 'suspended_until', v_old.suspended_until),
    jsonb_build_object('suspended', p_suspend, 'until', case when p_suspend then p_until end),
    btrim(p_reason)
  );
end;
$$;
revoke all on function public.admin_set_suspended(uuid, boolean, text, timestamptz) from public, anon;
grant execute on function public.admin_set_suspended(uuid, boolean, text, timestamptz) to authenticated;

-- -----------------------------------------------------------------------------
-- Visible account status
-- -----------------------------------------------------------------------------
grant select (deleted_at, suspended_until) on public.profiles to authenticated;

-- 'suspended' / 'deleted' for a provider account, null otherwise (including
-- active providers and any non-provider). No dates or reasons.
create function public.get_account_status(p_user_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when p.deleted_at is not null then 'deleted'
           when p.suspended_at is not null and (p.suspended_until is null or p.suspended_until > now()) then 'suspended'
         end
  from public.profiles p
  join public.provider_profiles pp on pp.user_id = p.id
  where p.id = p_user_id;
$$;
revoke all on function public.get_account_status(uuid) from public;
grant execute on function public.get_account_status(uuid) to anon, authenticated;

-- -----------------------------------------------------------------------------
-- Admin statistics and user directory follow the running-suspension rule
-- -----------------------------------------------------------------------------
create or replace function public.admin_platform_stats()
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
    'users',                 (select count(*) from public.profiles where deleted_at is null),
    'suspended_users',       (select count(*) from public.profiles
                              where deleted_at is null and suspended_at is not null
                                and (suspended_until is null or suspended_until > now())),
    'users_by_role',         (select coalesce(jsonb_object_agg(role, n), '{}') from
                               (select role, count(*) n from public.user_roles group by role) r),
    'identity_by_status',    (select coalesce(jsonb_object_agg(status, n), '{}') from
                               (select status, count(*) n from public.identity_verifications group by status) s),
    'pending_identity',      (select count(*) from public.identity_verifications where status = 'pending'),
    'pending_credentials',   (select count(*) from public.professional_credentials where status = 'pending'),
    'pending_police',        (select count(*) from public.police_verifications where status = 'submitted'),
    'police_by_status',      (select coalesce(jsonb_object_agg(status, n), '{}') from
                               (select status, count(*) n from public.police_verifications group by status) p),
    'listed_providers',      (select count(*) from public.provider_profiles where is_listed),
    'blocked_listings',      (select count(*) from public.provider_profiles where listing_blocked_at is not null),
    'active_services',       (select count(*) from public.provider_services where is_active),
    'bookings_total',        (select count(*) from public.bookings),
    'bookings_by_status',    (select coalesce(jsonb_object_agg(status, n), '{}') from
                               (select status, count(*) n from public.bookings group by status) b),
    'active_employment',     (select count(*) from public.bookings
                              where engagement_type <> 'one_time' and status = 'confirmed'
                                and (ends_at is null or ends_at > now())),
    'disputed_payments',     (select count(*) from public.bookings where payment_status = 'disputed'),
    'open_reports',          (select count(*) from public.reports where status in ('open', 'in_review'))
  );
end;
$$;

drop function public.admin_list_users(text, public.app_role, text, uuid, integer, integer);

create function public.admin_list_users(
  p_search  text default null,
  p_role    public.app_role default null,
  p_status  text default null,     -- 'active' | 'suspended' | 'deleted' | null
  p_user_id uuid default null,
  p_limit   integer default 25,
  p_offset  integer default 0
)
returns table (
  id                uuid,
  display_name      text,
  email             text,
  phone             text,
  roles             public.app_role[],
  identity_status   public.verification_status,
  suspended_at      timestamptz,
  suspended_until   timestamptz,
  is_suspended      boolean,
  suspension_reason text,
  deleted_at        timestamptz,
  created_at        timestamptz,
  last_sign_in_at   timestamptz,
  total_count       bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_status is not null and p_status not in ('active', 'suspended', 'deleted') then
    raise exception 'Unknown status filter' using errcode = '22023';
  end if;
  return query
    with base as (
      select p.*,
             (p.deleted_at is null and p.suspended_at is not null
              and (p.suspended_until is null or p.suspended_until > now())) as running
      from public.profiles p
    )
    select p.id, p.display_name,
           case when p.deleted_at is null then u.email::text end,
           up.phone,
           coalesce(array(select r.role from public.user_roles r where r.user_id = p.id order by r.role), '{}'),
           coalesce(iv.status, 'not_submitted'::public.verification_status),
           case when p.running then p.suspended_at end,
           case when p.running then p.suspended_until end,
           p.running,
           case when p.running then p.suspension_reason end,
           p.deleted_at, p.created_at, u.last_sign_in_at,
           count(*) over ()
    from base p
    join auth.users u on u.id = p.id
    left join public.user_private up on up.user_id = p.id
    left join public.identity_verifications iv on iv.user_id = p.id
    where (p_user_id is null or p.id = p_user_id)
      and (v_q is null or p.display_name ilike '%' || v_q || '%' or u.email ilike '%' || v_q || '%'
           or coalesce(up.phone, '') ilike '%' || v_q || '%')
      and (p_role is null or exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = p_role))
      and (p_status is null
           or (p_status = 'deleted' and p.deleted_at is not null)
           or (p_status = 'suspended' and p.running)
           or (p_status = 'active' and p.deleted_at is null and not p.running))
    order by p.created_at desc
    limit least(greatest(coalesce(p_limit, 25), 1), 100) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke all on function public.admin_list_users(text, public.app_role, text, uuid, integer, integer) from public, anon;
grant execute on function public.admin_list_users(text, public.app_role, text, uuid, integer, integer) to authenticated;

-- -----------------------------------------------------------------------------
-- Shared erasure (moved unchanged from delete_my_account, migration 22)
-- -----------------------------------------------------------------------------
create function private.erase_account(p_uid uuid)
returns table (bucket_id text, path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_roles public.app_role[];
  v_buckets text[];
  v_paths text[];
begin
  select coalesce(array_agg(r.role order by r.role), '{}') into v_roles
  from public.user_roles r where r.user_id = p_uid;

  -- The user's files, collected before the records that reference them go.
  -- Chat files already sent stay with the (kept) conversation.
  select coalesce(array_agg(o.bucket_id order by o.bucket_id, o.name), '{}'),
         coalesce(array_agg(o.name order by o.bucket_id, o.name), '{}')
    into v_buckets, v_paths
  from storage.objects o
  where (o.bucket_id in ('identity-documents', 'professional-documents', 'police-documents', 'avatars')
         and (storage.foldername(o.name))[1] = p_uid::text)
     or (o.bucket_id = 'chat-attachments'
         and split_part(o.name, '/', 2) = p_uid::text
         and not private.is_chat_file_attached(o.name));

  -- Mark first: from here on the account counts as blocked for everyone.
  update public.profiles
     set display_name = 'Deleted user', avatar_path = null, city_id = null, area_id = null, area_name = null,
         suspended_at = null, suspended_until = null, suspension_reason = null,
         deleted_at = now()
   where id = p_uid;

  -- Identity, professional and police records (identity first: it points at an address).
  delete from private.identity_cnic where user_id = p_uid;
  delete from public.identity_verifications where user_id = p_uid;
  delete from public.professional_credentials where provider_id = p_uid;
  delete from public.police_verifications where provider_id = p_uid;

  -- Addresses: delete unused ones, anonymise those kept by past bookings.
  delete from public.addresses a
   where a.user_id = p_uid
     and not exists (select 1 from public.bookings b where b.address_id = a.id);
  update public.addresses
     set label = 'Removed', address_line = 'Address removed', landmark = null, is_primary = false
   where user_id = p_uid;

  delete from public.user_private where user_id = p_uid;
  delete from public.seeker_profiles where user_id = p_uid;
  update public.provider_profiles
     set is_listed = false, headline = '', bio = null, years_experience = 0, languages = '{}', gender = null
   where user_id = p_uid;
  update public.provider_services set is_active = false where provider_id = p_uid and is_active;
  delete from public.availability where provider_id = p_uid;
  delete from public.time_off where provider_id = p_uid;
  delete from public.favourites where user_id = p_uid or provider_id = p_uid;
  delete from public.user_blocks where blocker_id = p_uid or blocked_id = p_uid;
  delete from public.notifications where user_id = p_uid;
  delete from public.user_roles where user_id = p_uid;

  -- Close the login for good (same email can register again as a new person).
  update auth.users
     set email = p_uid::text || '@deleted.invalid',
         phone = null, phone_confirmed_at = null,
         encrypted_password = '',
         email_change = '', email_change_token_new = '', email_change_token_current = '',
         phone_change = '', phone_change_token = '',
         confirmation_token = '', recovery_token = '', reauthentication_token = '',
         raw_user_meta_data = '{}'::jsonb,
         banned_until = 'infinity',
         deleted_at = now()
   where id = p_uid;
  delete from auth.identities where user_id = p_uid;
  delete from auth.sessions where user_id = p_uid;
  delete from auth.refresh_tokens where user_id = p_uid::text;
  delete from auth.one_time_tokens where user_id = p_uid;
  delete from auth.mfa_factors where user_id = p_uid;

  insert into public.account_deletions (user_id, roles) values (p_uid, v_roles);

  return query select f.b, f.p from unnest(v_buckets, v_paths) as f(b, p);
end;
$$;
revoke all on function private.erase_account(uuid) from public, anon, authenticated;

-- Self-deletion: same checks as before, erasure now shared.
create or replace function public.delete_my_account(p_confirm text)
returns table (bucket_id text, path text)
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
  if p_confirm is distinct from 'DELETE' then
    raise exception 'Type DELETE to confirm.' using errcode = '22023';
  end if;
  if exists (select 1 from public.profiles where id = v_uid and deleted_at is not null) then
    raise exception 'This account has already been deleted.' using errcode = '22023';
  end if;
  if exists (select 1 from public.user_roles where user_id = v_uid and role = 'admin') then
    raise exception 'Admin accounts cannot be deleted here. Ask another admin to remove your admin role first.'
      using errcode = '42501';
  end if;

  -- Unfinished work must be finished or cancelled first.
  if exists (select 1 from public.bookings
             where (customer_id = v_uid or provider_id = v_uid) and status in ('pending', 'confirmed')) then
    raise exception 'Finish or cancel your pending and confirmed bookings first.' using errcode = '55000';
  end if;
  if exists (select 1 from public.job_posts where customer_id = v_uid and status = 'open') then
    raise exception 'Close your open job posts first.' using errcode = '55000';
  end if;
  if exists (select 1 from public.job_applications
             where worker_id = v_uid and status in ('applied', 'shortlisted', 'offered')) then
    raise exception 'Withdraw your active job applications first.' using errcode = '55000';
  end if;

  return query select * from private.erase_account(v_uid);
end;
$$;

-- -----------------------------------------------------------------------------
-- Admin deletes an account
-- -----------------------------------------------------------------------------
create function public.admin_delete_account(p_user_id uuid, p_confirm_name text, p_reason text)
returns table (bucket_id text, path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin uuid := (select auth.uid());
  v_profile public.profiles;
  v_roles public.app_role[];
  v_reason text := btrim(coalesce(p_reason, ''));
  v_b record;
  v_bookings integer := 0;
  v_posts integer := 0;
  v_apps integer := 0;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_user_id = v_admin then
    raise exception 'Admins cannot delete their own account here' using errcode = '42501';
  end if;
  if char_length(v_reason) < 5 then
    raise exception 'A reason is required' using errcode = '22023';
  end if;

  select * into v_profile from public.profiles where id = p_user_id for update;
  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;
  if v_profile.deleted_at is not null then
    raise exception 'This account has already been deleted' using errcode = '55000';
  end if;
  if lower(btrim(coalesce(p_confirm_name, ''))) is distinct from lower(btrim(v_profile.display_name)) then
    raise exception 'Type the account name exactly to confirm' using errcode = '22023';
  end if;
  select coalesce(array_agg(r.role order by r.role), '{}') into v_roles
  from public.user_roles r where r.user_id = p_user_id;
  if 'admin' = any (v_roles) then
    raise exception 'Remove the admin role before deleting an admin account' using errcode = '55000';
  end if;

  -- Close unfinished work, telling the other side.
  for v_b in
    select b.id, b.customer_id, b.provider_id from public.bookings b
    where (b.customer_id = p_user_id or b.provider_id = p_user_id) and b.status in ('pending', 'confirmed')
    for update
  loop
    update public.bookings
    set status = 'cancelled', cancelled_at = now(), cancelled_by = v_admin,
        cancellation_reason = 'Cancelled by GharSaathi: the other account was removed.'
    where id = v_b.id;
    if v_b.customer_id <> p_user_id then
      perform private.notify(v_b.customer_id, 'booking.cancelled', 'Booking cancelled by GharSaathi',
        'The other account was removed from GharSaathi.', '/customer/bookings/' || v_b.id);
    end if;
    if v_b.provider_id <> p_user_id then
      perform private.notify(v_b.provider_id, 'booking.cancelled', 'Booking cancelled by GharSaathi',
        'The other account was removed from GharSaathi.', '/provider/bookings/' || v_b.id);
    end if;
    v_bookings := v_bookings + 1;
  end loop;

  update public.job_applications set status = 'not_selected'
  where status in ('applied', 'shortlisted')
    and job_id in (select j.id from public.job_posts j where j.customer_id = p_user_id and j.status = 'open');
  update public.job_posts set status = 'closed' where customer_id = p_user_id and status = 'open';
  get diagnostics v_posts = row_count;
  update public.job_applications set status = 'withdrawn'
  where worker_id = p_user_id and status in ('applied', 'shortlisted', 'offered');
  get diagnostics v_apps = row_count;

  -- Audit before erasing (the entry keeps the id, roles and counts; no personal data).
  perform private.log_admin_action('user.delete', 'profiles', p_user_id::text,
    jsonb_build_object('roles', v_roles),
    jsonb_build_object('deleted', true, 'bookings_cancelled', v_bookings,
                       'job_posts_closed', v_posts, 'applications_withdrawn', v_apps),
    v_reason);

  return query select * from private.erase_account(p_user_id);
end;
$$;
revoke all on function public.admin_delete_account(uuid, text, text) from public, anon;
grant execute on function public.admin_delete_account(uuid, text, text) to authenticated;

-- Admins may remove files left in the folders of DELETED accounts only.
create function private.is_deleted_account_folder(p_bucket text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.deleted_at is not null
      and p.id::text = case
                         when p_bucket = 'chat-attachments' then split_part(p_name, '/', 2)
                         else (storage.foldername(p_name))[1]
                       end
  );
$$;
revoke all on function private.is_deleted_account_folder(text, text) from public, anon;
grant execute on function private.is_deleted_account_folder(text, text) to authenticated;

create policy "deleted accounts: admin removes files" on storage.objects
  for delete to authenticated
  using (
    (select private.is_admin())
    and bucket_id in ('identity-documents', 'professional-documents', 'police-documents', 'avatars', 'chat-attachments')
    and (bucket_id <> 'chat-attachments' or not private.is_chat_file_attached(name))
    and private.is_deleted_account_folder(bucket_id, name)
  );

-- Record this migration in Supabase's migration history.
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261216000100', 'timed_suspension_and_admin_delete')
on conflict (version) do nothing;
