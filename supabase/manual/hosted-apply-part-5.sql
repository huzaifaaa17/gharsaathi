-- GharSaathi: apply to the HOSTED project via Dashboard > SQL Editor (one run). Requires part 4.
-- Admin platform. Adds columns, one enum, admin functions and indexes. No existing data is changed or deleted.
-- The SQL Editor may warn about a destructive operation: it is the DROP FUNCTION of
-- admin_review_identity (old 3-argument version), which is recreated straight away with a
-- 4th argument (structured rejection reason). No table, row or file is dropped.

-- =============================================================================
-- 19. Admin platform management.
--
-- Adds, for admins only (every function checks private.is_admin() and writes
-- an admin_audit_logs entry):
--   * richer platform statistics;
--   * structured identity rejection reasons (about the SUBMISSION, never about
--     the person), alongside the note the user sees;
--   * listing blocks and service disabling that providers cannot undo;
--   * admin cancellation of bookings / employment agreements;
--   * a user directory (contact details for admins; never CNIC data);
--   * an audit entry whenever an admin opens a private document.
-- Nothing is dropped except admin_review_identity, which is recreated with an
-- extra optional parameter (same behaviour). No data is changed.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Statistics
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
    'users',                 (select count(*) from public.profiles),
    'suspended_users',       (select count(*) from public.profiles where suspended_at is not null),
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

-- -----------------------------------------------------------------------------
-- Identity review with a structured reason
-- -----------------------------------------------------------------------------
create type public.identity_rejection_reason as enum (
  'document_unreadable',   -- blurry, cropped, glare
  'document_incomplete',   -- a side or the photo is missing
  'details_mismatch',      -- name/number on the card does not match the form
  'photo_mismatch',        -- selfie does not match the card photo
  'document_expired',
  'not_a_cnic',            -- wrong document uploaded
  'other'
);

alter table public.identity_verifications
  add column rejection_reason public.identity_rejection_reason;

drop function public.admin_review_identity(uuid, public.verification_status, text);

create function public.admin_review_identity(
  p_user_id uuid,
  p_decision public.verification_status,
  p_note text default null,
  p_reason public.identity_rejection_reason default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_before public.verification_status;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_user_id = (select auth.uid()) then
    raise exception 'Admins cannot review their own verification' using errcode = '42501';
  end if;
  if p_decision not in ('verified', 'rejected', 'resubmission_required') then
    raise exception 'Invalid decision %', p_decision using errcode = '22023';
  end if;
  if p_decision <> 'verified' and (p_note is null or char_length(trim(p_note)) < 5) then
    raise exception 'A reason is required when rejecting or requesting resubmission' using errcode = '22023';
  end if;
  if p_decision <> 'verified' and p_reason is null then
    raise exception 'Choose a rejection reason' using errcode = '22023';
  end if;
  select status into v_before
  from public.identity_verifications
  where user_id = p_user_id
  for update;
  if v_before is null then
    raise exception 'No verification submission for this user' using errcode = 'P0002';
  end if;
  if v_before <> 'pending' then
    raise exception 'Only pending submissions can be reviewed (current: %)', v_before using errcode = '55000';
  end if;
  update public.identity_verifications
  set status = p_decision,
      reviewed_by = (select auth.uid()),
      reviewed_at = now(),
      review_note = nullif(trim(p_note), ''),
      rejection_reason = case when p_decision = 'verified' then null else p_reason end
  where user_id = p_user_id;
  perform private.log_admin_action(
    'identity.review', 'identity_verifications', p_user_id::text,
    jsonb_build_object('status', v_before),
    jsonb_build_object('status', p_decision, 'rejection_reason', p_reason),
    nullif(trim(p_note), '')
  );
  perform private.notify(p_user_id, 'identity.' || p_decision::text,
    case p_decision when 'verified' then 'Identity verified'
                    when 'rejected' then 'Identity verification not accepted'
                    else 'Please resubmit your identity documents' end,
    case when p_decision = 'verified' then 'Your CNIC identity check is complete.'
         else 'Open your verification page to see why and what to do next.' end,
    '/account/verification');
end;
$$;
revoke all on function public.admin_review_identity(uuid, public.verification_status, text, public.identity_rejection_reason) from public, anon;
grant execute on function public.admin_review_identity(uuid, public.verification_status, text, public.identity_rejection_reason) to authenticated;

-- -----------------------------------------------------------------------------
-- Listing blocks (provider cannot relist while blocked)
-- -----------------------------------------------------------------------------
alter table public.provider_profiles
  add column listing_blocked_at   timestamptz,
  add column listing_block_reason text check (char_length(listing_block_reason) <= 500);

create function private.guard_listing_block()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.is_listed and new.listing_blocked_at is not null then
    raise exception 'This profile has been unlisted by GharSaathi: %. Contact support.', new.listing_block_reason
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_listing_block() from public, anon, authenticated;

create trigger provider_profiles_listing_block
  before insert or update of is_listed, listing_blocked_at on public.provider_profiles
  for each row execute function private.guard_listing_block();

create function public.admin_set_listing_blocked(p_provider_id uuid, p_block boolean, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_before public.provider_profiles;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) < 5 then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  select * into v_before from public.provider_profiles where user_id = p_provider_id for update;
  if not found then
    raise exception 'Provider not found' using errcode = 'P0002';
  end if;
  update public.provider_profiles
  set listing_blocked_at = case when p_block then now() else null end,
      listing_block_reason = case when p_block then btrim(p_reason) else null end,
      is_listed = case when p_block then false else is_listed end
  where user_id = p_provider_id;
  perform private.log_admin_action(
    case when p_block then 'listing.block' else 'listing.unblock' end, 'provider_profiles', p_provider_id::text,
    jsonb_build_object('is_listed', v_before.is_listed, 'blocked', v_before.listing_blocked_at is not null),
    jsonb_build_object('blocked', p_block), btrim(p_reason));
  perform private.notify(p_provider_id, case when p_block then 'listing.blocked' else 'listing.unblocked' end,
    case when p_block then 'Your profile has been unlisted' else 'You can list your profile again' end,
    case when p_block then 'Reason: ' || left(btrim(p_reason), 400) else 'GharSaathi has lifted the listing block.' end,
    '/provider');
end;
$$;
revoke all on function public.admin_set_listing_blocked(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_listing_blocked(uuid, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Service disabling (provider cannot reactivate while disabled)
-- -----------------------------------------------------------------------------
alter table public.provider_services
  add column admin_disabled_at     timestamptz,
  add column admin_disabled_reason text check (char_length(admin_disabled_reason) <= 500);

create function private.guard_service_admin_disabled()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.is_active and new.admin_disabled_at is not null then
    raise exception 'This service was disabled by GharSaathi: %. Contact support.', new.admin_disabled_reason
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function private.guard_service_admin_disabled() from public, anon, authenticated;

create trigger provider_services_admin_disabled
  before insert or update of is_active, admin_disabled_at on public.provider_services
  for each row execute function private.guard_service_admin_disabled();

create function public.admin_set_service_disabled(p_service_id uuid, p_disable boolean, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_before public.provider_services;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) < 5 then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  select * into v_before from public.provider_services where id = p_service_id for update;
  if not found then
    raise exception 'Service not found' using errcode = 'P0002';
  end if;
  update public.provider_services
  set admin_disabled_at = case when p_disable then now() else null end,
      admin_disabled_reason = case when p_disable then btrim(p_reason) else null end,
      is_active = case when p_disable then false else is_active end
  where id = p_service_id;
  perform private.log_admin_action(
    case when p_disable then 'service.disable' else 'service.enable' end, 'provider_services', p_service_id::text,
    jsonb_build_object('is_active', v_before.is_active, 'title', v_before.title),
    jsonb_build_object('disabled', p_disable), btrim(p_reason));
  perform private.notify(v_before.provider_id, case when p_disable then 'service.disabled' else 'service.enabled' end,
    case when p_disable then 'A service was disabled' else 'A service can be offered again' end,
    left(v_before.title, 80) || case when p_disable then ' — reason: ' || left(btrim(p_reason), 300) else '' end,
    '/provider/services');
end;
$$;
revoke all on function public.admin_set_service_disabled(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_service_disabled(uuid, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Admin cancellation of a booking or employment agreement
-- -----------------------------------------------------------------------------
create function public.admin_cancel_booking(p_booking_id uuid, p_reason text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_b public.bookings;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_reason is null or char_length(btrim(p_reason)) < 5 then
    raise exception 'A reason is required' using errcode = '22023';
  end if;
  select * into v_b from public.bookings where id = p_booking_id for update;
  if not found then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;
  if v_b.status not in ('pending', 'confirmed') then
    raise exception 'Only pending or confirmed bookings can be cancelled (current: %)', v_b.status using errcode = '55000';
  end if;
  update public.bookings
  set status = 'cancelled', cancelled_at = now(), cancelled_by = (select auth.uid()),
      cancellation_reason = 'Cancelled by GharSaathi: ' || btrim(p_reason)
  where id = p_booking_id;
  perform private.log_admin_action('booking.cancel', 'bookings', p_booking_id::text,
    jsonb_build_object('status', v_b.status), jsonb_build_object('status', 'cancelled'), btrim(p_reason));
  perform private.notify(v_b.customer_id, 'booking.cancelled', 'Booking cancelled by GharSaathi',
    left(btrim(p_reason), 400), '/customer/bookings/' || p_booking_id);
  perform private.notify(v_b.provider_id, 'booking.cancelled', 'Booking cancelled by GharSaathi',
    left(btrim(p_reason), 400), '/provider/bookings/' || p_booking_id);
end;
$$;
revoke all on function public.admin_cancel_booking(uuid, text) from public, anon;
grant execute on function public.admin_cancel_booking(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- User directory (admins only). Contact details yes; CNIC data never.
-- -----------------------------------------------------------------------------
create function public.admin_list_users(
  p_search  text default null,
  p_role    public.app_role default null,
  p_status  text default null,     -- 'active' | 'suspended' | null
  p_user_id uuid default null,
  p_limit   integer default 25,
  p_offset  integer default 0
)
returns table (
  id               uuid,
  display_name     text,
  email            text,
  phone            text,
  roles            public.app_role[],
  identity_status  public.verification_status,
  suspended_at     timestamptz,
  suspension_reason text,
  created_at       timestamptz,
  last_sign_in_at  timestamptz,
  total_count      bigint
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
  if p_status is not null and p_status not in ('active', 'suspended') then
    raise exception 'Unknown status filter' using errcode = '22023';
  end if;
  return query
    select p.id, p.display_name, u.email::text, up.phone,
           coalesce(array(select r.role from public.user_roles r where r.user_id = p.id order by r.role), '{}'),
           coalesce(iv.status, 'not_submitted'::public.verification_status),
           p.suspended_at, p.suspension_reason, p.created_at, u.last_sign_in_at,
           count(*) over ()
    from public.profiles p
    join auth.users u on u.id = p.id
    left join public.user_private up on up.user_id = p.id
    left join public.identity_verifications iv on iv.user_id = p.id
    where (p_user_id is null or p.id = p_user_id)
      and (v_q is null or p.display_name ilike '%' || v_q || '%' or u.email ilike '%' || v_q || '%'
           or coalesce(up.phone, '') ilike '%' || v_q || '%')
      and (p_role is null or exists (select 1 from public.user_roles r where r.user_id = p.id and r.role = p_role))
      and (p_status is null or (p_status = 'suspended') = (p.suspended_at is not null))
    order by p.created_at desc
    limit least(greatest(coalesce(p_limit, 25), 1), 100) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke all on function public.admin_list_users(text, public.app_role, text, uuid, integer, integer) from public, anon;
grant execute on function public.admin_list_users(text, public.app_role, text, uuid, integer, integer) to authenticated;

-- -----------------------------------------------------------------------------
-- Audit: an admin opened a private document (CNIC images, certificates, police
-- evidence). Called by the server whenever it creates signed URLs for an admin.
-- -----------------------------------------------------------------------------
create function public.admin_log_document_access(p_kind text, p_target_table text, p_target_id text)
returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_kind not in ('identity_documents', 'professional_documents', 'police_documents')
     or p_target_table not in ('identity_verifications', 'professional_credentials', 'police_verifications')
     or p_target_id is null or char_length(p_target_id) > 64 then
    raise exception 'Invalid document access record' using errcode = '22023';
  end if;
  perform private.log_admin_action('document.viewed', p_target_table, p_target_id, null,
    jsonb_build_object('kind', p_kind), null);
end;
$$;
revoke all on function public.admin_log_document_access(text, text, text) from public, anon;
grant execute on function public.admin_log_document_access(text, text, text) to authenticated;

create index if not exists admin_audit_logs_created_idx on public.admin_audit_logs (created_at desc);
create index if not exists admin_audit_logs_action_idx on public.admin_audit_logs (action, created_at desc);

insert into supabase_migrations.schema_migrations (version, name) values
  ('20261211000900', 'admin_platform')
on conflict (version) do nothing;
