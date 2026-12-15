-- GharSaathi: apply to the HOSTED project via Dashboard > SQL Editor (one run). Requires part 7.
-- Lets a user delete their own account (no admin approval). Adds one column (profiles.deleted_at),
-- one table (account_deletions, admin read only) and one function (delete_my_account), and updates
-- private.is_blocked_between so deleted accounts cannot be contacted. No existing data is changed.
-- Safe to run once only: it stops with an error (and changes nothing) if already applied.
-- The SQL Editor may warn about a destructive operation: that is the code INSIDE delete_my_account,
-- which only runs later when a signed-in user deletes their own account. Running this file deletes nothing.

-- ===================== 20261211001200_delete_own_account.sql =====================
-- =============================================================================
-- 22. A user deletes their own account (no admin approval).
--
-- Personal data is ERASED; shared history is KEPT for the other people:
--
--   Erased: name (shown as "Deleted user"), photo, phone, legal name, CNIC
--   number, identity / credential / police records, addresses (anonymised
--   where a past booking points at them), bio and household details, weekly
--   hours, time off, favourites, blocks, notifications and all roles. The
--   login is closed: the email is replaced, the password removed, the account
--   banned and every session revoked, so the same email can sign up again.
--
--   Kept: past bookings, chats (closed), reviews, reports, job history and
--   admin audit logs, so other users and admins are not harmed and a reported
--   person cannot erase evidence.
--
-- Refused for admins (an admin account is never self-deleted in the app) and
-- while there is unfinished work: pending / confirmed bookings on either side,
-- open job posts or active job applications.
--
-- Files in Storage cannot be deleted from SQL. The function returns the
-- user's files; the server removes them through the Storage API in the same
-- request (the Storage policies allow it once the records above are gone).
--
-- A deleted account can no longer be contacted: is_blocked_between() now also
-- returns true for deleted profiles, which closes conversations, messages,
-- bookings and job applications through the existing guards.
-- =============================================================================

alter table public.profiles add column deleted_at timestamptz;

-- Minimal record that an account was deleted (no personal data). Admin read only.
create table public.account_deletions (
  user_id    uuid primary key,
  roles      public.app_role[] not null default '{}',
  deleted_at timestamptz not null default now()
);
alter table public.account_deletions enable row level security;
create policy "account_deletions: admin read" on public.account_deletions
  for select to authenticated using ((select private.is_admin()));
revoke insert, update, delete on public.account_deletions from anon, authenticated;

-- Deleted accounts behave as blocked for everyone.
create or replace function private.is_blocked_between(p_a uuid, p_b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_blocks
    where (blocker_id = p_a and blocked_id = p_b) or (blocker_id = p_b and blocked_id = p_a)
  )
  or exists (select 1 from public.profiles where id in (p_a, p_b) and deleted_at is not null);
$$;

create function public.delete_my_account(p_confirm text)
returns table (bucket_id text, path text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_roles public.app_role[];
  v_buckets text[];
  v_paths text[];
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

  select coalesce(array_agg(role order by role), '{}') into v_roles from public.user_roles where user_id = v_uid;
  if 'admin' = any (v_roles) then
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

  -- The user's files, collected before the records that reference them go.
  -- Chat files already sent stay with the (kept) conversation.
  select coalesce(array_agg(o.bucket_id order by o.bucket_id, o.name), '{}'),
         coalesce(array_agg(o.name order by o.bucket_id, o.name), '{}')
    into v_buckets, v_paths
  from storage.objects o
  where (o.bucket_id in ('identity-documents', 'professional-documents', 'police-documents', 'avatars')
         and (storage.foldername(o.name))[1] = v_uid::text)
     or (o.bucket_id = 'chat-attachments'
         and split_part(o.name, '/', 2) = v_uid::text
         and not private.is_chat_file_attached(o.name));

  -- Mark first: from here on the account counts as blocked for everyone.
  update public.profiles
     set display_name = 'Deleted user', avatar_path = null, city_id = null, area_id = null, area_name = null,
         deleted_at = now()
   where id = v_uid;

  -- Identity, professional and police records (identity first: it points at an address).
  delete from private.identity_cnic where user_id = v_uid;
  delete from public.identity_verifications where user_id = v_uid;
  delete from public.professional_credentials where provider_id = v_uid;
  delete from public.police_verifications where provider_id = v_uid;

  -- Addresses: delete unused ones, anonymise those kept by past bookings.
  delete from public.addresses a
   where a.user_id = v_uid
     and not exists (select 1 from public.bookings b where b.address_id = a.id);
  update public.addresses
     set label = 'Removed', address_line = 'Address removed', landmark = null, is_primary = false
   where user_id = v_uid;

  delete from public.user_private where user_id = v_uid;
  delete from public.seeker_profiles where user_id = v_uid;
  update public.provider_profiles
     set is_listed = false, headline = '', bio = null, years_experience = 0, languages = '{}', gender = null
   where user_id = v_uid;
  update public.provider_services set is_active = false where provider_id = v_uid and is_active;
  delete from public.availability where provider_id = v_uid;
  delete from public.time_off where provider_id = v_uid;
  delete from public.favourites where user_id = v_uid or provider_id = v_uid;
  delete from public.user_blocks where blocker_id = v_uid or blocked_id = v_uid;
  delete from public.notifications where user_id = v_uid;
  delete from public.user_roles where user_id = v_uid;

  -- Close the login for good (same email can register again as a new person).
  update auth.users
     set email = v_uid::text || '@deleted.invalid',
         phone = null, phone_confirmed_at = null,
         encrypted_password = '',
         email_change = '', email_change_token_new = '', email_change_token_current = '',
         phone_change = '', phone_change_token = '',
         confirmation_token = '', recovery_token = '', reauthentication_token = '',
         raw_user_meta_data = '{}'::jsonb,
         banned_until = 'infinity',
         deleted_at = now()
   where id = v_uid;
  delete from auth.identities where user_id = v_uid;
  delete from auth.sessions where user_id = v_uid;
  delete from auth.refresh_tokens where user_id = v_uid::text;
  delete from auth.one_time_tokens where user_id = v_uid;
  delete from auth.mfa_factors where user_id = v_uid;

  insert into public.account_deletions (user_id, roles) values (v_uid, v_roles);

  return query select b, p from unnest(v_buckets, v_paths) as f(b, p);
end;
$$;
revoke all on function public.delete_my_account(text) from public, anon;
grant execute on function public.delete_my_account(text) to authenticated;

-- Record this migration in Supabase's migration history.
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261211001200', 'delete_own_account')
on conflict (version) do nothing;
