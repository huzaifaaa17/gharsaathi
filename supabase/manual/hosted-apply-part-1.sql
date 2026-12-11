-- GharSaathi: apply to the HOSTED project via Dashboard > SQL Editor.
-- Generated from supabase/migrations; run part 1 first, then part 2, each as one run.
-- Safe to run once only: it stops with an error (and changes nothing) if already applied.

-- ===================== 20261211000100_police_workflow_and_town_text.sql =====================
-- =============================================================================
-- 11. Police verification workflow + free-text town on addresses.
--
-- A. Police verification becomes its own workflow:
--      requested -> pending (applied to the police) -> submitted (evidence
--      uploaded) -> completed | rejected
--    * Only an admin can complete it, and only after recording HOW the
--      certificate was confirmed with the issuing authority.
--    * Completion can expire (expires_on); an expired record is not "verified".
--    * Customers only ever see a yes/no badge (get_provider_badges). The table
--      and the private evidence bucket stay owner/admin only.
--    * Nothing here reads or infers anything from a CNIC, and rejection reasons
--      are about the DOCUMENT only (never about criminal history).
--    * Existing rows are mapped without ever producing 'completed': anything
--      previously approved goes back to 'submitted' for re-review.
--
-- B. Users type their town/area instead of choosing it from a fixed list:
--    addresses and bookings store city_id + area_name. The old area_id stays
--    (nullable) for existing data; the database still derives city + town from
--    an area_id when one is given, but clients can no longer write area_id.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- B. Town / area as free text
-- -----------------------------------------------------------------------------
alter table public.addresses
  add column city_id   smallint references public.cities (id) on delete restrict,
  add column area_name text;

update public.addresses a
set city_id = ar.city_id, area_name = ar.name
from public.areas ar
where ar.id = a.area_id and (a.city_id is null or a.area_name is null);

alter table public.addresses
  alter column city_id set not null,
  alter column area_name set not null,
  alter column area_id drop not null,
  add constraint addresses_area_name_check
    check (char_length(area_name) between 2 and 80 and area_name = btrim(area_name));
create index addresses_city_id_idx on public.addresses (city_id);

-- Fill city/town from a legacy area_id, tidy whitespace, and drop a stale
-- area_id when the town is edited.
create function private.normalize_address()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_city smallint;
  v_name text;
begin
  if new.area_id is not null and (new.city_id is null or new.area_name is null) then
    select a.city_id, a.name into v_city, v_name from public.areas a where a.id = new.area_id;
    new.city_id   := coalesce(new.city_id, v_city);
    new.area_name := coalesce(new.area_name, v_name);
  end if;
  if new.area_name is not null then
    new.area_name := nullif(regexp_replace(btrim(new.area_name), '\s+', ' ', 'g'), '');
  end if;
  if tg_op = 'UPDATE'
     and (new.city_id, new.area_name) is distinct from (old.city_id, old.area_name)
     and new.area_id is not distinct from old.area_id then
    new.area_id := null;
  end if;
  return new;
end;
$$;
revoke all on function private.normalize_address() from public, anon, authenticated;

create trigger addresses_normalize
  before insert or update on public.addresses
  for each row execute function private.normalize_address();

-- Clients write the typed town, never an area id.
revoke insert (area_id), update (area_id) on public.addresses from authenticated;
grant insert (city_id, area_name) on public.addresses to authenticated;
grant update (city_id, area_name) on public.addresses to authenticated;

-- Locked addresses (identity / active booking) also cover the new columns.
create or replace function private.guard_address_change()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  if (new.address_line, new.city_id, new.area_name, new.area_id, new.landmark)
     is distinct from (old.address_line, old.city_id, old.area_name, old.area_id, old.landmark) then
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

-- Bookings keep the general location (shown to the provider before the full
-- address is shared) as city + typed town, copied from the address.
alter table public.bookings
  add column city_id   smallint references public.cities (id) on delete restrict,
  add column area_name text;

update public.bookings b
set city_id = a.city_id, area_name = a.area_name
from public.addresses a
where a.id = b.address_id;

alter table public.bookings
  alter column area_id drop not null,
  alter column city_id set not null,
  alter column area_name set not null;
create index bookings_city_idx on public.bookings (city_id);

create function private.booking_copy_location()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  select a.city_id, a.area_name, a.area_id
  into new.city_id, new.area_name, new.area_id
  from public.addresses a where a.id = new.address_id;
  return new;
end;
$$;
revoke all on function private.booking_copy_location() from public, anon, authenticated;

create trigger bookings_copy_location
  before insert or update of address_id on public.bookings
  for each row execute function private.booking_copy_location();

-- Identity submission takes the city and the typed town.
drop function public.submit_identity_verification(text, text, text, text, text, text, integer, text, boolean, text);

create function public.submit_identity_verification(
  p_full_legal_name text,
  p_cnic_number text,
  p_cnic_front_path text,
  p_cnic_back_path text,
  p_photo_path text,
  p_address_line text,
  p_city_id smallint,
  p_area_name text,
  p_landmark text,
  p_consent boolean,
  p_consent_version text
)
returns public.verification_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_current public.verification_status;
  v_address_id uuid;
  v_path text;
  v_hmac text;
  v_area text := nullif(regexp_replace(btrim(coalesce(p_area_name, '')), '\s+', ' ', 'g'), '');
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if p_consent is distinct from true then
    raise exception 'Explicit consent to identity verification is required' using errcode = '22023';
  end if;
  if p_consent_version is null or char_length(p_consent_version) = 0 then
    raise exception 'Consent version is required' using errcode = '22023';
  end if;
  if not exists (select 1 from public.cities where id = p_city_id and is_active) then
    raise exception 'Choose a city we serve' using errcode = '22023';
  end if;
  if v_area is null or char_length(v_area) not between 2 and 80 then
    raise exception 'Town / area must be 2 to 80 characters' using errcode = '22023';
  end if;

  v_current := private.identity_status(v_uid);
  if v_current in ('pending', 'verified') then
    raise exception 'Verification is already %', v_current using errcode = '55000';
  end if;

  foreach v_path in array array[p_cnic_front_path, p_cnic_back_path, p_photo_path] loop
    if v_path is null or split_part(v_path, '/', 1) <> v_uid::text then
      raise exception 'Document path must be inside your own folder' using errcode = '42501';
    end if;
    if not exists (
      select 1 from storage.objects
      where bucket_id = 'identity-documents' and name = v_path
    ) then
      raise exception 'Document % has not been uploaded', v_path using errcode = '22023';
    end if;
  end loop;
  if p_cnic_front_path = p_cnic_back_path or p_cnic_front_path = p_photo_path or p_cnic_back_path = p_photo_path then
    raise exception 'Each document must be a different file' using errcode = '22023';
  end if;

  if p_cnic_number is null or p_cnic_number !~ '^[0-9]{5}-[0-9]{7}-[0-9]$' then
    raise exception 'CNIC must be in 12345-1234567-1 format' using errcode = '23514';
  end if;

  v_hmac := private.cnic_hmac(p_cnic_number);
  if exists (
    select 1 from private.identity_cnic
    where cnic_hmac = v_hmac and user_id <> v_uid
  ) then
    raise exception 'This CNIC is already linked to another account' using errcode = '23505';
  end if;

  insert into private.identity_cnic (user_id, cnic_ciphertext, cnic_hmac)
  values (v_uid, extensions.pgp_sym_encrypt(p_cnic_number, private.cnic_key()), v_hmac)
  on conflict (user_id) do update set
    cnic_ciphertext = excluded.cnic_ciphertext,
    cnic_hmac       = excluded.cnic_hmac,
    updated_at      = now();

  update public.addresses set is_primary = false where user_id = v_uid and is_primary;
  insert into public.addresses (user_id, label, address_line, city_id, area_name, landmark, is_primary)
  values (v_uid, 'Home', p_address_line, p_city_id, v_area, nullif(trim(p_landmark), ''), true)
  returning id into v_address_id;

  update public.user_private set full_legal_name = p_full_legal_name where user_id = v_uid;

  insert into public.identity_verifications as iv (
    user_id, full_legal_name, cnic_masked, cnic_front_path, cnic_back_path, photo_path,
    residential_address_id, consent_given_at, consent_version, status, submitted_at
  ) values (
    v_uid, p_full_legal_name, private.mask_cnic(p_cnic_number), p_cnic_front_path, p_cnic_back_path, p_photo_path,
    v_address_id, now(), p_consent_version, 'pending', now()
  )
  on conflict (user_id) do update set
    full_legal_name        = excluded.full_legal_name,
    cnic_masked            = excluded.cnic_masked,
    cnic_front_path        = excluded.cnic_front_path,
    cnic_back_path         = excluded.cnic_back_path,
    photo_path             = excluded.photo_path,
    residential_address_id = excluded.residential_address_id,
    consent_given_at       = excluded.consent_given_at,
    consent_version        = excluded.consent_version,
    status                 = 'pending',
    submitted_at           = now(),
    submission_count       = iv.submission_count + 1,
    reviewed_by            = null,
    reviewed_at            = null,
    review_note            = null;

  return 'pending';
end;
$$;
revoke all on function public.submit_identity_verification(text, text, text, text, text, text, smallint, text, text, boolean, text) from public, anon;
grant execute on function public.submit_identity_verification(text, text, text, text, text, text, smallint, text, text, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- A. Police verification workflow
-- -----------------------------------------------------------------------------
create type public.police_verification_status as enum (
  'requested',   -- process started (by the provider or an admin); nothing filed yet
  'pending',     -- provider has applied to the police; waiting for the authority
  'submitted',   -- certificate / report uploaded; waiting for GharSaathi review
  'completed',   -- an admin confirmed it with the issuing authority
  'rejected'     -- the evidence was not accepted (document-level reason only)
);

-- Reasons describe the DOCUMENT, never a person's criminal history.
create type public.police_rejection_reason as enum (
  'document_unreadable',
  'details_mismatch',
  'not_authentic',
  'expired',
  'authority_not_recognised',
  'other'
);

-- Which services should ask for police verification (shown to providers).
alter table public.service_categories
  add column police_verification_recommended boolean not null default false;
update public.service_categories
set police_verification_recommended = true
where 'house_helper' = any (allowed_roles);

alter table public.police_verifications rename column certificate_number to reference_number;
alter table public.police_verifications rename column issuing_authority  to authority;
alter table public.police_verifications rename column issuing_district   to district;
alter table public.police_verifications rename column issued_on          to verified_on;

alter table public.police_verifications
  alter column reference_number drop not null,
  alter column authority        drop not null,
  alter column district         drop not null,
  alter column verified_on      drop not null,
  alter column document_path    drop not null,
  alter column submitted_at     drop not null,
  alter column submitted_at     drop default,
  alter column submission_count set default 0,
  add column workflow_status       public.police_verification_status,
  add column requested_at          timestamptz,
  add column requested_by          uuid references auth.users (id) on delete set null,
  add column request_note          text check (char_length(request_note) <= 500),
  add column application_reference text check (char_length(application_reference) between 3 and 60),
  add column applied_on            date,
  add column expires_on            date,
  add column rejection_reason      public.police_rejection_reason,
  add column confirmation_method   text check (char_length(confirmation_method) between 10 and 500);

-- Map existing rows. Never produce 'completed' from old data: an earlier
-- approval did not record how the certificate was confirmed.
update public.police_verifications set
  workflow_status = case status
    when 'pending'               then 'submitted'
    when 'verified'              then 'submitted'
    when 'rejected'              then 'rejected'
    when 'resubmission_required' then 'rejected'
    else 'requested'
  end::public.police_verification_status,
  rejection_reason = case when status in ('rejected', 'resubmission_required')
                          then 'other'::public.police_rejection_reason end,
  reviewed_by = case when status in ('pending', 'verified') then null else reviewed_by end,
  reviewed_at = case when status in ('pending', 'verified') then null else reviewed_at end,
  requested_at = coalesce(submitted_at, now());

drop index public.police_verifications_review_idx;
alter table public.police_verifications drop column status;
alter table public.police_verifications rename column workflow_status to status;
alter table public.police_verifications
  alter column status set not null,
  alter column status set default 'requested',
  alter column requested_at set not null,
  alter column requested_at set default now(),
  add constraint police_pending_has_application check (
    status <> 'pending'
    or (application_reference is not null and authority is not null and applied_on is not null)),
  add constraint police_evidence_complete check (
    status not in ('submitted', 'completed')
    or (reference_number is not null and authority is not null and district is not null
        and verified_on is not null and document_path is not null and submitted_at is not null)),
  add constraint police_completed_reviewed check (
    status <> 'completed'
    or (reviewed_by is not null and reviewed_at is not null and confirmation_method is not null)),
  add constraint police_rejected_has_reason check (status <> 'rejected' or rejection_reason is not null),
  add constraint police_expiry_after_verification check (
    expires_on is null or verified_on is null or expires_on > verified_on);
create index police_verifications_review_idx on public.police_verifications (status, submitted_at);
create index police_verifications_requested_by_idx on public.police_verifications (requested_by);

create function private.karachi_today()
returns date
language sql stable set search_path = ''
as $$ select (now() at time zone 'Asia/Karachi')::date $$;
revoke all on function private.karachi_today() from public;
grant execute on function private.karachi_today() to anon, authenticated;

-- The ONLY definition of "police verified": completed by an admin and not expired.
create function private.is_police_verified(p_provider_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.police_verifications
    where provider_id = p_provider_id and status = 'completed'
      and (expires_on is null or expires_on >= private.karachi_today()));
$$;
revoke all on function private.is_police_verified(uuid) from public;
grant execute on function private.is_police_verified(uuid) to anon, authenticated;

-- A completed record that has expired can be started again.
create function private.police_can_restart(p_status public.police_verification_status, p_expires_on date)
returns boolean
language sql stable set search_path = ''
as $$
  select p_status = 'rejected'
      or (p_status = 'completed' and p_expires_on is not null and p_expires_on < private.karachi_today());
$$;
revoke all on function private.police_can_restart(public.police_verification_status, date) from public, anon, authenticated;

create function private.assert_active_provider(p_uid uuid)
returns void
language plpgsql stable security definer set search_path = ''
as $$
begin
  if p_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not private.user_has_any_role(p_uid, array['house_helper', 'nurse', 'physiotherapist']::public.app_role[]) then
    raise exception 'Only providers can be police verified' using errcode = '42501';
  end if;
  if not private.is_active_account(p_uid) then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;
end;
$$;
revoke all on function private.assert_active_provider(uuid) from public, anon, authenticated;

drop function public.submit_police_verification(text, text, text, date, text);
drop function public.admin_review_police_verification(uuid, public.verification_status, text);

-- Provider starts the process.
create function public.request_police_verification()
returns public.police_verification_status
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.police_verifications;
begin
  perform private.assert_active_provider(v_uid);
  select * into v_row from public.police_verifications where provider_id = v_uid for update;
  if found and not private.police_can_restart(v_row.status, v_row.expires_on) then
    raise exception 'Police verification is already %', v_row.status using errcode = '55000';
  end if;

  insert into public.police_verifications as pv (provider_id, status, requested_at, requested_by)
  values (v_uid, 'requested', now(), v_uid)
  on conflict (provider_id) do update set
    status = 'requested', requested_at = now(), requested_by = v_uid, request_note = null,
    rejection_reason = null, review_note = null, reviewed_by = null, reviewed_at = null,
    confirmation_method = null;
  return 'requested';
end;
$$;
revoke all on function public.request_police_verification() from public, anon;
grant execute on function public.request_police_verification() to authenticated;

-- Admin asks a provider to get police verification. Audited.
create function public.admin_request_police_verification(p_provider_id uuid, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_row public.police_verifications;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if not private.user_has_any_role(p_provider_id, array['house_helper', 'nurse', 'physiotherapist']::public.app_role[]) then
    raise exception 'Only providers can be police verified' using errcode = '22023';
  end if;
  select * into v_row from public.police_verifications where provider_id = p_provider_id for update;
  if found and not private.police_can_restart(v_row.status, v_row.expires_on) then
    raise exception 'Police verification is already %', v_row.status using errcode = '55000';
  end if;

  insert into public.police_verifications as pv (provider_id, status, requested_at, requested_by, request_note)
  values (p_provider_id, 'requested', now(), (select auth.uid()), nullif(trim(p_note), ''))
  on conflict (provider_id) do update set
    status = 'requested', requested_at = now(), requested_by = excluded.requested_by,
    request_note = excluded.request_note, rejection_reason = null, review_note = null,
    reviewed_by = null, reviewed_at = null, confirmation_method = null;

  perform private.log_admin_action(
    'police.request', 'police_verifications', p_provider_id::text,
    case when v_row.provider_id is null then null else jsonb_build_object('status', v_row.status) end,
    jsonb_build_object('status', 'requested'), nullif(trim(p_note), ''));
end;
$$;
revoke all on function public.admin_request_police_verification(uuid, text) from public, anon;
grant execute on function public.admin_request_police_verification(uuid, text) to authenticated;

-- Provider records that they applied to the police (e.g. Police Khidmat Markaz).
create function public.mark_police_application_filed(
  p_authority text,
  p_district text,
  p_application_reference text,
  p_applied_on date
)
returns public.police_verification_status
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.police_verifications;
begin
  perform private.assert_active_provider(v_uid);
  if p_applied_on is null or p_applied_on > private.karachi_today() then
    raise exception 'Application date is required and cannot be in the future' using errcode = '22023';
  end if;
  select * into v_row from public.police_verifications where provider_id = v_uid for update;
  if found and not (v_row.status in ('requested', 'pending') or private.police_can_restart(v_row.status, v_row.expires_on)) then
    raise exception 'Police verification is already %', v_row.status using errcode = '55000';
  end if;

  insert into public.police_verifications as pv (
    provider_id, status, requested_at, requested_by, authority, district, application_reference, applied_on
  ) values (
    v_uid, 'pending', now(), v_uid, trim(p_authority), trim(p_district), trim(p_application_reference), p_applied_on
  )
  on conflict (provider_id) do update set
    status = 'pending', authority = excluded.authority, district = excluded.district,
    application_reference = excluded.application_reference, applied_on = excluded.applied_on,
    rejection_reason = null, review_note = null, reviewed_by = null, reviewed_at = null,
    confirmation_method = null;
  return 'pending';
end;
$$;
revoke all on function public.mark_police_application_filed(text, text, text, date) from public, anon;
grant execute on function public.mark_police_application_filed(text, text, text, date) to authenticated;

-- Provider uploads the certificate / report for review.
create function public.submit_police_evidence(
  p_authority text,
  p_district text,
  p_reference_number text,
  p_verified_on date,
  p_expires_on date,
  p_document_path text
)
returns public.police_verification_status
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row public.police_verifications;
begin
  perform private.assert_active_provider(v_uid);
  if p_verified_on is null or p_verified_on > private.karachi_today() then
    raise exception 'Verification date is required and cannot be in the future' using errcode = '22023';
  end if;
  if p_expires_on is not null and p_expires_on <= p_verified_on then
    raise exception 'Expiry date must be after the verification date' using errcode = '22023';
  end if;
  if p_expires_on is not null and p_expires_on < private.karachi_today() then
    raise exception 'This certificate has already expired' using errcode = '22023';
  end if;
  select * into v_row from public.police_verifications where provider_id = v_uid for update;
  if found and not (v_row.status in ('requested', 'pending') or private.police_can_restart(v_row.status, v_row.expires_on)) then
    raise exception 'Police verification is already %', v_row.status using errcode = '55000';
  end if;

  perform private.assert_own_upload('police-documents', p_document_path);

  insert into public.police_verifications as pv (
    provider_id, status, requested_at, requested_by, authority, district, reference_number,
    verified_on, expires_on, document_path, submitted_at, submission_count
  ) values (
    v_uid, 'submitted', now(), v_uid, trim(p_authority), trim(p_district), trim(p_reference_number),
    p_verified_on, p_expires_on, p_document_path, now(), 1
  )
  on conflict (provider_id) do update set
    status = 'submitted', authority = excluded.authority, district = excluded.district,
    reference_number = excluded.reference_number, verified_on = excluded.verified_on,
    expires_on = excluded.expires_on, document_path = excluded.document_path,
    submitted_at = now(), submission_count = pv.submission_count + 1,
    rejection_reason = null, review_note = null, reviewed_by = null, reviewed_at = null,
    confirmation_method = null;
  return 'submitted';
end;
$$;
revoke all on function public.submit_police_evidence(text, text, text, date, date, text) from public, anon;
grant execute on function public.submit_police_evidence(text, text, text, date, date, text) to authenticated;

-- Admin decision. 'completed' needs a recorded confirmation with the authority.
create function public.admin_review_police_verification(
  p_provider_id uuid,
  p_decision public.police_verification_status,
  p_confirmation_method text default null,
  p_rejection_reason public.police_rejection_reason default null,
  p_note text default null,
  p_expires_on date default null
)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_row public.police_verifications;
  v_expires date;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_provider_id = (select auth.uid()) then
    raise exception 'Admins cannot review their own police verification' using errcode = '42501';
  end if;
  if p_decision not in ('completed', 'rejected') then
    raise exception 'Decision must be completed or rejected' using errcode = '22023';
  end if;

  select * into v_row from public.police_verifications where provider_id = p_provider_id for update;
  if not found then
    raise exception 'No police verification for this provider' using errcode = 'P0002';
  end if;
  -- submitted -> completed | rejected; completed -> rejected (revocation).
  if not (v_row.status = 'submitted' or (v_row.status = 'completed' and p_decision = 'rejected')) then
    raise exception 'Police verification cannot move from % to %', v_row.status, p_decision using errcode = '55000';
  end if;

  if p_decision = 'completed' then
    if p_confirmation_method is null or char_length(trim(p_confirmation_method)) < 10 then
      raise exception 'Record how the certificate was confirmed with the issuing authority' using errcode = '22023';
    end if;
    if not exists (select 1 from storage.objects
                   where bucket_id = 'police-documents' and name = v_row.document_path) then
      raise exception 'The evidence document is missing' using errcode = '22023';
    end if;
    v_expires := coalesce(p_expires_on, v_row.expires_on);
    if v_expires is not null and (v_expires < private.karachi_today() or v_expires <= v_row.verified_on) then
      raise exception 'Cannot complete an expired police verification' using errcode = '22023';
    end if;

    update public.police_verifications
    set status = 'completed', confirmation_method = trim(p_confirmation_method), expires_on = v_expires,
        rejection_reason = null, review_note = nullif(trim(p_note), ''),
        reviewed_by = (select auth.uid()), reviewed_at = now()
    where provider_id = p_provider_id;
  else
    if p_rejection_reason is null then
      raise exception 'Choose a rejection reason' using errcode = '22023';
    end if;
    if p_rejection_reason = 'other' and (p_note is null or char_length(trim(p_note)) < 5) then
      raise exception 'Explain the reason' using errcode = '22023';
    end if;

    update public.police_verifications
    set status = 'rejected', rejection_reason = p_rejection_reason, review_note = nullif(trim(p_note), ''),
        reviewed_by = (select auth.uid()), reviewed_at = now()
    where provider_id = p_provider_id;
  end if;

  perform private.log_admin_action(
    'police.review', 'police_verifications', p_provider_id::text,
    jsonb_build_object('status', v_row.status),
    jsonb_build_object('status', p_decision, 'rejection_reason', p_rejection_reason),
    nullif(trim(coalesce(p_confirmation_method, p_note)), ''));
end;
$$;
revoke all on function public.admin_review_police_verification(uuid, public.police_verification_status, text, public.police_rejection_reason, text, date) from public, anon;
grant execute on function public.admin_review_police_verification(uuid, public.police_verification_status, text, public.police_rejection_reason, text, date) to authenticated;

-- Customers see a yes/no badge only.
create or replace function public.get_provider_badges(p_provider_id uuid)
returns table (
  identity_verified boolean,
  police_verified boolean,
  verified_credentials public.credential_type[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    private.is_identity_verified(p_provider_id),
    private.is_police_verified(p_provider_id),
    coalesce((
      select array_agg(distinct credential_type order by credential_type)
      from public.professional_credentials
      where provider_id = p_provider_id and status = 'verified'
        and (expires_on is null or expires_on >= private.karachi_today())
    ), '{}')
  where private.is_provider_public(p_provider_id)
     or p_provider_id = (select auth.uid());
$$;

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
    'pending_credentials',   (select count(*) from public.professional_credentials where status = 'pending'),
    'pending_police',        (select count(*) from public.police_verifications where status = 'submitted'),
    'police_by_status',      (select coalesce(jsonb_object_agg(status, n), '{}') from
                               (select status, count(*) n from public.police_verifications group by status) p),
    'listed_providers',      (select count(*) from public.provider_profiles where is_listed),
    'bookings_by_status',    (select coalesce(jsonb_object_agg(status, n), '{}') from
                               (select status, count(*) n from public.bookings group by status) b),
    'disputed_payments',     (select count(*) from public.bookings where payment_status = 'disputed'),
    'open_reports',          (select count(*) from public.reports where status in ('open', 'in_review'))
  );
end;
$$;

-- ===================== 20261211000200_professional_qualifications.sql =====================
-- =============================================================================
-- 12. Professional qualification verification (nurses, physiotherapists).
--
-- Separate from CNIC identity (identity_verifications) and police verification
-- (police_verifications). Extends professional_credentials with:
--   * institution, qualification level, specialties, experience, and up to 4
--     supporting certificates (all documents in the private
--     'professional-documents' bucket)
--   * resubmission of a rejected / expired credential in place
--   * a full event history (credential_events), written by a trigger
--
-- Rules enforced here:
--   * Credentials are only ever approved by an admin through
--     admin_review_credential. A trigger refuses 'verified' unless the reviewer
--     is an admin who is not the provider. Nothing is auto-approved.
--   * Verifying a REGISTRATION requires the admin to record how it was checked
--     with the issuing council. Registration numbers are stored exactly as the
--     provider typed them; the platform never generates one.
--   * Healthcare categories now need ALL their required credentials:
--       nursing       -> nursing_degree AND nursing_registration
--       physiotherapy -> physiotherapy_degree (registration optional: where applicable)
--   * The public only sees approved, unexpired credentials, without
--     registration numbers, documents, notes or reviewer details.
-- =============================================================================

create type public.qualification_level as enum (
  'certificate', 'diploma', 'bachelors', 'post_rn_bachelors', 'masters', 'doctorate', 'other'
);

-- -----------------------------------------------------------------------------
-- Specialties (controlled list, per role)
-- -----------------------------------------------------------------------------
create table public.healthcare_specialties (
  slug       text primary key check (slug ~ '^[a-z0-9-]+$'),
  role       public.app_role not null check (role in ('nurse', 'physiotherapist')),
  name       text not null check (char_length(name) between 2 and 80),
  sort_order smallint not null default 0
);

insert into public.healthcare_specialties (slug, role, name, sort_order) values
  ('elderly-care',          'nurse', 'Elderly care', 1),
  ('post-operative-care',   'nurse', 'Post-operative care', 2),
  ('wound-care',            'nurse', 'Wound care and dressing', 3),
  ('injections-iv',         'nurse', 'Injections and IV therapy', 4),
  ('critical-care',         'nurse', 'Critical / ICU care', 5),
  ('palliative-care',       'nurse', 'Palliative care', 6),
  ('paediatric-nursing',    'nurse', 'Paediatric nursing', 7),
  ('maternal-newborn-care', 'nurse', 'Mother and newborn care', 8),
  ('diabetes-care',         'nurse', 'Diabetes care', 9),
  ('orthopaedic-rehab',     'physiotherapist', 'Orthopaedic rehabilitation', 1),
  ('neurological-rehab',    'physiotherapist', 'Neurological rehabilitation (stroke, spinal injury)', 2),
  ('post-surgical-rehab',   'physiotherapist', 'Post-surgical rehabilitation', 3),
  ('sports-rehab',          'physiotherapist', 'Sports injury rehabilitation', 4),
  ('geriatric-rehab',       'physiotherapist', 'Geriatric rehabilitation', 5),
  ('paediatric-rehab',      'physiotherapist', 'Paediatric rehabilitation', 6),
  ('cardiopulmonary-rehab', 'physiotherapist', 'Cardiopulmonary rehabilitation', 7),
  ('pain-management',       'physiotherapist', 'Chronic pain management', 8);

alter table public.healthcare_specialties enable row level security;
create policy "healthcare_specialties: public read" on public.healthcare_specialties
  for select to anon, authenticated using (true);
create policy "healthcare_specialties: admin write" on public.healthcare_specialties
  for all to authenticated
  using ((select private.is_admin())) with check ((select private.is_admin()));
revoke all on public.healthcare_specialties from anon, authenticated;
grant select on public.healthcare_specialties to anon, authenticated;
grant insert, update, delete on public.healthcare_specialties to authenticated;

-- -----------------------------------------------------------------------------
-- Credential columns
-- -----------------------------------------------------------------------------
alter table public.professional_credentials
  add column institution               text check (char_length(institution) between 2 and 150),
  add column qualification_level       public.qualification_level,
  add column specialties               text[] not null default '{}' check (cardinality(specialties) <= 10),
  add column supporting_document_paths text[] not null default '{}'
    check (cardinality(supporting_document_paths) <= 4),
  add column submission_count          integer not null default 1 check (submission_count >= 1),
  add column verification_method       text check (char_length(verification_method) between 10 and 500),
  add constraint professional_credentials_verified_reviewed
    check (status <> 'verified' or (reviewed_by is not null and reviewed_at is not null)),
  add constraint professional_credentials_no_self_review
    check (reviewed_by is distinct from provider_id);

-- Which role a credential type belongs to (null = any provider role).
create function private.credential_role(p_type public.credential_type)
returns public.app_role
language sql immutable set search_path = ''
as $$
  select case
    when p_type in ('nursing_degree', 'nursing_registration') then 'nurse'::public.app_role
    when p_type in ('physiotherapy_degree', 'physiotherapy_registration') then 'physiotherapist'::public.app_role
  end;
$$;
revoke all on function private.credential_role(public.credential_type) from public, anon, authenticated;

-- Integrity: specialties belong to the right role; approval only by an admin.
create function private.guard_professional_credential()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_slug text;
  v_role public.app_role;
  v_expected public.app_role := private.credential_role(new.credential_type);
begin
  if tg_op = 'INSERT' or new.specialties is distinct from old.specialties then
    if (select count(distinct s) from unnest(new.specialties) s) <> cardinality(new.specialties) then
      raise exception 'Each specialty can only be listed once' using errcode = '22023';
    end if;
    foreach v_slug in array new.specialties loop
      select role into v_role from public.healthcare_specialties where slug = v_slug;
      if v_role is null then
        raise exception 'Unknown specialty %', v_slug using errcode = '22023';
      end if;
      if (v_expected is not null and v_role <> v_expected)
         or (v_expected is null and not private.user_has_any_role(new.provider_id, array[v_role])) then
        raise exception 'Specialty % does not match this qualification', v_slug using errcode = '22023';
      end if;
    end loop;
  end if;

  if new.status = 'verified' and (tg_op = 'INSERT' or old.status is distinct from 'verified') then
    if new.reviewed_by is null
       or new.reviewed_by = new.provider_id
       or not private.user_has_any_role(new.reviewed_by, array['admin']::public.app_role[]) then
      raise exception 'Credentials can only be approved by an admin reviewer' using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.guard_professional_credential() from public, anon, authenticated;

create trigger professional_credentials_guard
  before insert or update on public.professional_credentials
  for each row execute function private.guard_professional_credential();

-- -----------------------------------------------------------------------------
-- Event history (audit). Rows survive withdrawal of the credential.
-- -----------------------------------------------------------------------------
create table public.credential_events (
  id            bigint generated always as identity primary key,
  credential_id uuid not null,
  provider_id   uuid not null references auth.users (id) on delete cascade,
  event         text not null check (event in
                  ('submitted', 'resubmitted', 'verified', 'rejected', 'resubmission_required', 'withdrawn')),
  actor_id      uuid references auth.users (id) on delete set null,
  note          text,
  snapshot      jsonb not null,
  created_at    timestamptz not null default now()
);
create index credential_events_credential_idx on public.credential_events (credential_id, created_at);
create index credential_events_provider_idx on public.credential_events (provider_id);
create index credential_events_actor_idx on public.credential_events (actor_id);

alter table public.credential_events enable row level security;
create policy "credential_events: owner or admin read" on public.credential_events
  for select to authenticated
  using (provider_id = (select auth.uid()) or (select private.is_admin()));
revoke all on public.credential_events from anon, authenticated;
grant select on public.credential_events to authenticated;

create function private.log_credential_event()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_event text;
  v_row public.professional_credentials := coalesce(new, old);
begin
  if tg_op = 'INSERT' then
    v_event := 'submitted';
  elsif tg_op = 'DELETE' then
    -- Account deletion cascades here; there is no one left to keep history for.
    if not exists (select 1 from auth.users where id = old.provider_id) then
      return null;
    end if;
    v_event := 'withdrawn';
  elsif new.submission_count > old.submission_count then
    v_event := 'resubmitted';
  elsif new.status is distinct from old.status and new.status <> 'pending' then
    v_event := new.status::text;
  else
    return null;
  end if;

  insert into public.credential_events (credential_id, provider_id, event, actor_id, note, snapshot)
  values (
    v_row.id, v_row.provider_id, v_event, (select auth.uid()),
    case when v_event in ('verified', 'rejected', 'resubmission_required')
         then coalesce(v_row.verification_method, v_row.review_note) end,
    to_jsonb(v_row) - 'updated_at'
  );
  return null;
end;
$$;
revoke all on function private.log_credential_event() from public, anon, authenticated;

create trigger professional_credentials_events
  after insert or update or delete on public.professional_credentials
  for each row execute function private.log_credential_event();

-- Supporting documents and documents in the history are review evidence too.
create or replace function private.is_document_referenced(p_bucket text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_bucket
    when 'professional-documents' then
      exists (select 1 from public.professional_credentials
              where document_path = p_name or p_name = any (supporting_document_paths))
      or exists (select 1 from public.credential_events
                 where snapshot ->> 'document_path' = p_name
                    or snapshot -> 'supporting_document_paths' ? p_name)
    when 'police-documents' then exists (
      select 1 from public.police_verifications where document_path = p_name)
    else false
  end;
$$;

-- -----------------------------------------------------------------------------
-- Publishing rule: ALL required credentials must be verified and current.
-- -----------------------------------------------------------------------------
create function private.has_all_verified_credentials(p_user_id uuid, p_types public.credential_type[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from unnest(p_types) as t(credential_type)
    where not private.has_verified_credential(p_user_id, array[t.credential_type])
  );
$$;
revoke all on function private.has_all_verified_credentials(uuid, public.credential_type[]) from public;
grant execute on function private.has_all_verified_credentials(uuid, public.credential_type[]) to anon, authenticated;

comment on column public.service_categories.required_credentials is
  'Every one of these credential types must be verified and unexpired before the category can be offered.';

update public.service_categories
set required_credentials = array['nursing_degree', 'nursing_registration']::public.credential_type[]
where slug = 'nursing';
update public.service_categories
set required_credentials = array['physiotherapy_degree']::public.credential_type[]
where slug = 'physiotherapy';

create or replace function private.can_offer_category(p_provider_id uuid, p_category_id smallint)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.service_categories c
    where c.id = p_category_id
      and c.is_active
      and private.user_has_any_role(p_provider_id, c.allowed_roles)
      and private.is_identity_verified(p_provider_id)
      and private.is_active_account(p_provider_id)
      and private.has_all_verified_credentials(p_provider_id, c.required_credentials)
  );
$$;

-- -----------------------------------------------------------------------------
-- RPC: submit, or resubmit (p_credential_id), a credential. Always 'pending'.
-- -----------------------------------------------------------------------------
drop function public.submit_professional_credential(
  public.credential_type, text, text, text, date, date, text, text, text, smallint, text);

create function public.submit_professional_credential(
  p_credential_type           public.credential_type,
  p_title                     text,
  p_issuing_body              text default null,
  p_registration_number       text default null,
  p_issued_on                 date default null,
  p_expires_on                date default null,
  p_reference_name            text default null,
  p_reference_phone           text default null,
  p_reference_relationship    text default null,
  p_experience_years          smallint default null,
  p_document_path             text default null,
  p_institution               text default null,
  p_qualification_level       public.qualification_level default null,
  p_specialties               text[] default '{}',
  p_supporting_document_paths text[] default '{}',
  p_credential_id             uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_today date := private.karachi_today();
  v_row public.professional_credentials;
  v_id uuid;
  v_path text;
  v_supporting text[] := coalesce(p_supporting_document_paths, '{}');
  v_reg text := nullif(regexp_replace(btrim(coalesce(p_registration_number, '')), '\s+', ' ', 'g'), '');
  v_is_degree boolean := p_credential_type in ('nursing_degree', 'physiotherapy_degree');
  v_is_registration boolean := p_credential_type in ('nursing_registration', 'physiotherapy_registration');
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not private.is_active_account(v_uid) then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;
  if not private.credential_allowed_for(v_uid, p_credential_type) then
    raise exception 'Your role cannot submit a % credential', p_credential_type using errcode = '42501';
  end if;

  -- Dates
  if p_issued_on is not null and p_issued_on > v_today then
    raise exception 'Issue date cannot be in the future' using errcode = '22023';
  end if;
  if p_expires_on is not null and p_issued_on is not null and p_expires_on <= p_issued_on then
    raise exception 'Expiry date must be after the issue date' using errcode = '22023';
  end if;
  if p_expires_on is not null and p_expires_on < v_today then
    raise exception 'This credential has already expired' using errcode = '22023';
  end if;

  -- Qualifications need the institution, level and completion date.
  if v_is_degree then
    if p_institution is null or char_length(btrim(p_institution)) < 2 then
      raise exception 'Enter the institution that awarded the qualification' using errcode = '22023';
    end if;
    if p_qualification_level is null then
      raise exception 'Choose the qualification level' using errcode = '22023';
    end if;
    if p_issued_on is null then
      raise exception 'Enter the date the qualification was completed' using errcode = '22023';
    end if;
  end if;

  -- Registrations: number and body exactly as issued (never generated here).
  if v_is_registration then
    if v_reg is null or char_length(v_reg) not between 3 and 60 or v_reg !~ '^[A-Za-z0-9][A-Za-z0-9 /.-]*$' then
      raise exception 'Enter the registration number exactly as it appears on your certificate' using errcode = '22023';
    end if;
    if p_issuing_body is null or char_length(btrim(p_issuing_body)) < 2 then
      raise exception 'Enter the registering council' using errcode = '22023';
    end if;
  end if;

  if p_credential_type <> 'experience_reference' and p_document_path is null then
    raise exception 'Upload the certificate' using errcode = '22023';
  end if;

  -- Documents: all in the provider's own folder, all uploaded, all different.
  if p_document_path is not null then
    perform private.assert_own_upload('professional-documents', p_document_path);
  end if;
  if cardinality(v_supporting) > 4 then
    raise exception 'Attach at most 4 supporting documents' using errcode = '22023';
  end if;
  foreach v_path in array v_supporting loop
    perform private.assert_own_upload('professional-documents', v_path);
    if v_path = p_document_path then
      raise exception 'Each document must be a different file' using errcode = '22023';
    end if;
  end loop;
  if (select count(distinct p) from unnest(v_supporting) p) <> cardinality(v_supporting) then
    raise exception 'Each document must be a different file' using errcode = '22023';
  end if;

  if p_credential_id is null then
    -- Only one open registration of each kind at a time.
    if v_is_registration and exists (
      select 1 from public.professional_credentials
      where provider_id = v_uid and credential_type = p_credential_type
        and (status = 'pending'
             or (status = 'verified' and (expires_on is null or expires_on >= v_today)))
    ) then
      raise exception 'You already have this registration under review or verified' using errcode = '55000';
    end if;

    insert into public.professional_credentials (
      provider_id, credential_type, title, issuing_body, registration_number, issued_on, expires_on,
      reference_name, reference_phone, reference_relationship, experience_years, document_path,
      institution, qualification_level, specialties, supporting_document_paths
    ) values (
      v_uid, p_credential_type, btrim(p_title), nullif(btrim(p_issuing_body), ''), v_reg,
      p_issued_on, p_expires_on, nullif(btrim(p_reference_name), ''), p_reference_phone,
      nullif(btrim(p_reference_relationship), ''), p_experience_years, p_document_path,
      nullif(btrim(p_institution), ''), p_qualification_level, coalesce(p_specialties, '{}'), v_supporting
    )
    returning id into v_id;
    return v_id;
  end if;

  -- Resubmission of the provider's own rejected / expired credential.
  select * into v_row from public.professional_credentials
  where id = p_credential_id and provider_id = v_uid
  for update;
  if not found then
    raise exception 'Credential not found' using errcode = 'P0002';
  end if;
  if v_row.credential_type <> p_credential_type then
    raise exception 'The credential type cannot change on resubmission' using errcode = '22023';
  end if;
  if not (v_row.status in ('rejected', 'resubmission_required')
          or (v_row.status = 'verified' and v_row.expires_on is not null and v_row.expires_on < v_today)) then
    raise exception 'Only rejected or expired credentials can be resubmitted' using errcode = '55000';
  end if;

  update public.professional_credentials set
    title = btrim(p_title),
    issuing_body = nullif(btrim(p_issuing_body), ''),
    registration_number = v_reg,
    issued_on = p_issued_on,
    expires_on = p_expires_on,
    reference_name = nullif(btrim(p_reference_name), ''),
    reference_phone = p_reference_phone,
    reference_relationship = nullif(btrim(p_reference_relationship), ''),
    experience_years = p_experience_years,
    document_path = p_document_path,
    institution = nullif(btrim(p_institution), ''),
    qualification_level = p_qualification_level,
    specialties = coalesce(p_specialties, '{}'),
    supporting_document_paths = v_supporting,
    status = 'pending',
    submitted_at = now(),
    submission_count = v_row.submission_count + 1,
    reviewed_by = null,
    reviewed_at = null,
    review_note = null,
    verification_method = null
  where id = v_row.id;
  return v_row.id;
end;
$$;
revoke all on function public.submit_professional_credential(
  public.credential_type, text, text, text, date, date, text, text, text, smallint, text,
  text, public.qualification_level, text[], text[], uuid) from public, anon;
grant execute on function public.submit_professional_credential(
  public.credential_type, text, text, text, date, date, text, text, text, smallint, text,
  text, public.qualification_level, text[], text[], uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: admin decision. Audited (admin_audit_logs + credential_events).
-- -----------------------------------------------------------------------------
drop function public.admin_review_credential(uuid, public.verification_status, text);

create function public.admin_review_credential(
  p_credential_id uuid,
  p_decision public.verification_status,
  p_note text default null,
  p_verification_method text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.professional_credentials;
  v_path text;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_decision not in ('verified', 'rejected', 'resubmission_required') then
    raise exception 'Invalid decision %', p_decision using errcode = '22023';
  end if;
  if p_decision <> 'verified' and (p_note is null or char_length(btrim(p_note)) < 5) then
    raise exception 'A reason is required when rejecting or requesting resubmission' using errcode = '22023';
  end if;

  select * into v_row from public.professional_credentials where id = p_credential_id for update;
  if not found then
    raise exception 'Credential not found' using errcode = 'P0002';
  end if;
  if v_row.provider_id = (select auth.uid()) then
    raise exception 'Admins cannot review their own credentials' using errcode = '42501';
  end if;
  if not (v_row.status = 'pending' or (v_row.status = 'verified' and p_decision <> 'verified')) then
    raise exception 'Credential cannot move from % to %', v_row.status, p_decision using errcode = '55000';
  end if;

  if p_decision = 'verified' then
    if v_row.credential_type in ('nursing_registration', 'physiotherapy_registration')
       and (p_verification_method is null or char_length(btrim(p_verification_method)) < 10) then
      raise exception 'Record how the registration was checked with the council' using errcode = '22023';
    end if;
    if v_row.expires_on is not null and v_row.expires_on < private.karachi_today() then
      raise exception 'Cannot approve an expired credential' using errcode = '22023';
    end if;
    foreach v_path in array (array[v_row.document_path] || v_row.supporting_document_paths) loop
      if v_path is not null and not exists (
        select 1 from storage.objects where bucket_id = 'professional-documents' and name = v_path) then
        raise exception 'A submitted document is missing' using errcode = '22023';
      end if;
    end loop;
  end if;

  update public.professional_credentials
  set status = p_decision,
      reviewed_by = (select auth.uid()),
      reviewed_at = now(),
      review_note = nullif(btrim(p_note), ''),
      verification_method = case when p_decision = 'verified'
                                 then nullif(btrim(p_verification_method), '') else verification_method end
  where id = p_credential_id;

  perform private.log_admin_action(
    'credential.review', 'professional_credentials', p_credential_id::text,
    jsonb_build_object('status', v_row.status, 'type', v_row.credential_type),
    jsonb_build_object('status', p_decision, 'type', v_row.credential_type),
    nullif(btrim(coalesce(p_verification_method, p_note)), '')
  );
end;
$$;
revoke all on function public.admin_review_credential(uuid, public.verification_status, text, text) from public, anon;
grant execute on function public.admin_review_credential(uuid, public.verification_status, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Public: approved, unexpired credentials only. No registration numbers,
-- documents, notes, reviewers or reference contact details.
-- -----------------------------------------------------------------------------
create function public.get_provider_credentials(p_provider_id uuid)
returns table (
  credential_type     public.credential_type,
  title               text,
  qualification_level public.qualification_level,
  institution         text,
  issuing_body        text,
  completed_year      integer,
  specialties         text[],
  experience_years    smallint,
  verified_at         timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select c.credential_type, c.title, c.qualification_level, c.institution, c.issuing_body,
         extract(year from c.issued_on)::integer, c.specialties, c.experience_years, c.reviewed_at
  from public.professional_credentials c
  where c.provider_id = p_provider_id
    and c.status = 'verified'
    and (c.expires_on is null or c.expires_on >= private.karachi_today())
    and (private.is_provider_public(p_provider_id) or p_provider_id = (select auth.uid()))
  order by c.credential_type, c.issued_on desc nulls last;
$$;
revoke all on function public.get_provider_credentials(uuid) from public;
grant execute on function public.get_provider_credentials(uuid) to anon, authenticated;

-- ===================== 20261211000300_booking_enum_values.sql =====================
-- =============================================================================
-- 13. New enum values (own migration: a value added with ALTER TYPE cannot be
-- used in the same transaction).
--   * pricing_unit 'package'   : a fixed price for N sessions (e.g. physiotherapy
--                                rehabilitation programmes)
--   * report_reason 'employment_terms' : a dispute about agreed employment terms
-- =============================================================================
alter type public.pricing_unit add value if not exists 'package';
alter type public.report_reason add value if not exists 'employment_terms';

-- Record these migrations in Supabase's migration history.
insert into supabase_migrations.schema_migrations (version, name) values
  ('20261211000100', 'police_workflow_and_town_text'),
  ('20261211000200', 'professional_qualifications'),
  ('20261211000300', 'booking_enum_values')
on conflict (version) do nothing;
