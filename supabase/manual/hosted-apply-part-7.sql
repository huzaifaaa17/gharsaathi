-- GharSaathi: apply to the HOSTED project via Dashboard > SQL Editor (one run). Requires part 6.
-- Lets a user remove one of their own roles (e.g. stop working as a house helper but stay a customer).
-- Adds ONE function (remove_my_role). No table is changed and no existing data is changed or deleted.
-- Safe to run once only: it stops with an error (and changes nothing) if already applied.

-- ===================== 20261211001100_remove_own_role.sql =====================
-- =============================================================================
-- 21. A user removes one of their own roles (e.g. someone who is both a
--     customer and a house helper stops working as a house helper).
--
-- * Mirror of public.request_role: self-service, but checked in the database.
-- * Never the admin role, and never the last remaining role.
-- * Refused while that role still has unfinished work: pending or confirmed
--   bookings (including live-in / permanent employment), open job posts
--   (customer) or active job applications (provider).
-- * Past activity is KEPT for everyone else: bookings, reviews, chats, reports
--   and job history stay. Only the user_roles row is deleted.
-- * Provider side effects: services the remaining roles may not offer are
--   switched off; with no provider role left the listing is hidden as well.
--   The public gate (is_provider_public / can_offer_category) already depends
--   on the role, so nothing can stay published by mistake.
-- * The role can be added back later with request_role; profiles, hours and
--   (inactive) services are still there.
-- =============================================================================

create function public.remove_my_role(p_role public.app_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_remaining public.app_role[];
  v_provider_left boolean;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_role = 'admin' then
    raise exception 'The admin role cannot be removed here.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.user_roles where user_id = v_uid and role = p_role) then
    raise exception 'You do not have this role.' using errcode = '22023';
  end if;

  select coalesce(array_agg(role), '{}') into v_remaining
  from public.user_roles where user_id = v_uid and role <> p_role;
  if cardinality(v_remaining) = 0 then
    raise exception 'You need at least one role. This is your only role.' using errcode = '22023';
  end if;
  v_provider_left := v_remaining && array['house_helper', 'nurse', 'physiotherapist']::public.app_role[];

  if p_role = 'customer' then
    if exists (select 1 from public.bookings
               where customer_id = v_uid and status in ('pending', 'confirmed')) then
      raise exception 'Finish or cancel your pending and confirmed bookings as a customer first.' using errcode = '55000';
    end if;
    if exists (select 1 from public.job_posts where customer_id = v_uid and status = 'open') then
      raise exception 'Close your open job posts first.' using errcode = '55000';
    end if;
  else
    -- Provider role: only work this role is needed for blocks the removal.
    -- Without a service (e.g. hired through a job post) the work counts
    -- unless another provider role remains.
    if exists (
      select 1
      from public.bookings b
      left join public.provider_services s on s.id = b.service_id
      left join public.service_categories c on c.id = s.category_id
      where b.provider_id = v_uid
        and b.status in ('pending', 'confirmed')
        and case when c.id is null then not v_provider_left
                 else not (c.allowed_roles && v_remaining) end
    ) then
      raise exception 'Finish or cancel your pending and confirmed bookings for this work first.' using errcode = '55000';
    end if;
    if not v_provider_left and exists (
      select 1 from public.job_applications
      where worker_id = v_uid and status in ('applied', 'shortlisted', 'offered')
    ) then
      raise exception 'Withdraw your active job applications first.' using errcode = '55000';
    end if;
  end if;

  delete from public.user_roles where user_id = v_uid and role = p_role;

  if p_role <> 'customer' then
    -- Switch off services the remaining roles may not offer (history stays).
    update public.provider_services s
       set is_active = false
      from public.service_categories c
     where c.id = s.category_id
       and s.provider_id = v_uid
       and s.is_active
       and not (c.allowed_roles && v_remaining);
    if not v_provider_left then
      update public.provider_profiles set is_listed = false where user_id = v_uid and is_listed;
    end if;
  end if;
end;
$$;
revoke all on function public.remove_my_role(public.app_role) from public, anon;
grant execute on function public.remove_my_role(public.app_role) to authenticated;

-- Record this migration in Supabase's migration history.
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261211001100', 'remove_own_role')
on conflict (version) do nothing;
