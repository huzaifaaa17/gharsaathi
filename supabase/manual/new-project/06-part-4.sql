-- GharSaathi: apply to the HOSTED project via Dashboard > SQL Editor (one run). Requires part 3.
-- Replaces one function (start_conversation); no data is changed.

-- =============================================================================
-- 18. Messaging no longer requires identity verification.
--
-- Product decision: any signed-in, active customer may message a PUBLIC
-- provider (one who is listed and identity-verified) to ask questions before
-- verifying. Unchanged:
--   * hiring/booking still requires a verified identity (assert_can_book);
--   * providers can only message customers they share a booking with;
--   * suspended accounts cannot start conversations or send messages;
--   * only the two participants can read or send (RLS, migration 6/17);
--   * the 30-messages-a-minute limit and CNIC guards (migration 17).
-- Only the function body changes; no data is touched.
-- =============================================================================

create or replace function public.start_conversation(p_other_user_id uuid)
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

insert into supabase_migrations.schema_migrations (version, name) values
  ('20261211000800', 'messaging_without_identity')
on conflict (version) do nothing;
