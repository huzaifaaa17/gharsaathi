-- =============================================================================
-- GharSaathi — Migration 2: identity verification (customers AND providers)
--
-- * Users upload CNIC front/back + a photo to a PRIVATE bucket, under a folder
--   named after their own user id. Storage RLS enforces that folder.
-- * Submission and admin review happen only through SECURITY DEFINER RPCs.
--   Clients have no direct write access to identity_verifications.
-- * This is a manual document review by GharSaathi staff. It is NOT NADRA or
--   police verification, and the UI must never claim otherwise.
-- * The full CNIC number is never stored in an API-exposed table. It lives in
--   private.identity_cnic, encrypted with pgcrypto using a key held in
--   Supabase Vault, plus a keyed HMAC for duplicate detection. The exposed
--   table only carries a masked copy (35202-*******-1). Admins read the full
--   number through an audited RPC.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- Encryption key, generated once inside the database and stored in Vault.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'gharsathi_cnic_key') then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'gharsathi_cnic_key',
      'Encrypts CNIC numbers and keys the CNIC duplicate-detection HMAC'
    );
  end if;
end;
$$;

create function private.cnic_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'gharsathi_cnic_key';
$$;
revoke all on function private.cnic_key() from public, anon, authenticated;

create function private.cnic_hmac(p_cnic text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select encode(extensions.hmac(p_cnic, private.cnic_key(), 'sha256'), 'hex');
$$;
revoke all on function private.cnic_hmac(text) from public, anon, authenticated;

create function private.mask_cnic(p_cnic text)
returns text
language sql
immutable
set search_path = ''
as $$
  select left(p_cnic, 5) || '-*******-' || right(p_cnic, 1);
$$;

-- -----------------------------------------------------------------------------
-- Addresses (private). Shared with a provider only after a booking is
-- confirmed — that policy is added in the bookings migration.
-- -----------------------------------------------------------------------------
create table public.addresses (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  label        text not null default 'Home' check (char_length(label) between 1 and 40),
  address_line text not null check (char_length(address_line) between 5 and 300),
  area_id      integer not null references public.areas (id) on delete restrict,
  landmark     text check (char_length(landmark) <= 120),
  is_primary   boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index addresses_user_id_idx on public.addresses (user_id);
create index addresses_area_id_idx on public.addresses (area_id);
create unique index addresses_one_primary_per_user on public.addresses (user_id) where is_primary;

create trigger addresses_set_updated_at
  before update on public.addresses
  for each row execute function private.set_updated_at();

alter table public.addresses enable row level security;

create policy "addresses: owner read" on public.addresses
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "addresses: owner insert" on public.addresses
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy "addresses: owner update" on public.addresses
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "addresses: owner delete" on public.addresses
  for delete to authenticated using (user_id = (select auth.uid()));

revoke all on public.addresses from anon;

-- -----------------------------------------------------------------------------
-- Identity verifications: one row per user.
-- -----------------------------------------------------------------------------
create table public.identity_verifications (
  user_id                  uuid primary key references auth.users (id) on delete cascade,
  full_legal_name          text not null check (char_length(full_legal_name) between 2 and 120),
  -- Masked only, e.g. 35202-*******-1. The full number is in private.identity_cnic.
  cnic_masked              text not null check (cnic_masked ~ '^[0-9]{5}-\*{7}-[0-9]$'),
  cnic_front_path          text not null,
  cnic_back_path           text not null,
  photo_path               text not null,
  -- NO ACTION (not RESTRICT) so deleting the auth user can cascade to both tables.
  residential_address_id   uuid not null references public.addresses (id),
  consent_given_at         timestamptz not null,
  consent_version          text not null,
  status                   public.verification_status not null default 'pending',
  submission_count         integer not null default 1,
  submitted_at             timestamptz not null default now(),
  reviewed_by              uuid references auth.users (id) on delete set null,
  reviewed_at              timestamptz,
  review_note              text check (char_length(review_note) <= 1000),
  updated_at               timestamptz not null default now()
);
create index identity_verifications_status_idx on public.identity_verifications (status, submitted_at);
create index identity_verifications_address_idx on public.identity_verifications (residential_address_id);

-- Encrypted CNIC store. The private schema is not exposed through the Data API
-- and clients have no privileges on this table at all.
create table private.identity_cnic (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  cnic_ciphertext bytea not null,
  cnic_hmac       text not null unique,
  updated_at      timestamptz not null default now()
);
revoke all on private.identity_cnic from public, anon, authenticated;

create trigger identity_verifications_set_updated_at
  before update on public.identity_verifications
  for each row execute function private.set_updated_at();

alter table public.identity_verifications enable row level security;

create policy "identity_verifications: owner or admin read" on public.identity_verifications
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));

revoke all on public.identity_verifications from anon;
revoke insert, update, delete, truncate on public.identity_verifications from authenticated;

-- -----------------------------------------------------------------------------
-- Helpers
-- -----------------------------------------------------------------------------
create function private.identity_status(p_user_id uuid)
returns public.verification_status
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select status from public.identity_verifications where user_id = p_user_id),
    'not_submitted'::public.verification_status
  );
$$;

create function private.is_identity_verified(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.identity_status(p_user_id) = 'verified';
$$;

revoke all on function private.identity_status(uuid) from public;
revoke all on function private.is_identity_verified(uuid) from public;
grant execute on function private.identity_status(uuid) to authenticated;
grant execute on function private.is_identity_verified(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Private storage bucket for identity documents.
-- Path convention: {user_id}/{random}.{ext}
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'identity-documents', 'identity-documents', false, 5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
);

-- Owners may upload into their own folder, but not while a submission is
-- pending review or already verified (documents are frozen during review).
create policy "identity-documents: owner upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'identity-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and private.identity_status((select auth.uid())) not in ('pending', 'verified')
  );

create policy "identity-documents: owner or admin read" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'identity-documents'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or (select private.is_admin())
    )
  );

create policy "identity-documents: owner delete when not under review" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'identity-documents'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and private.identity_status((select auth.uid())) not in ('pending', 'verified')
  );
-- No UPDATE policy: files are never overwritten in place; upload a new one.

-- -----------------------------------------------------------------------------
-- RPC: submit (or resubmit) identity verification.
-- -----------------------------------------------------------------------------
create function public.submit_identity_verification(
  p_full_legal_name text,
  p_cnic_number text,
  p_cnic_front_path text,
  p_cnic_back_path text,
  p_photo_path text,
  p_address_line text,
  p_area_id integer,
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

  v_current := private.identity_status(v_uid);
  if v_current in ('pending', 'verified') then
    raise exception 'Verification is already %', v_current using errcode = '55000';
  end if;

  -- Every document must be in the caller's own folder and actually uploaded.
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

  -- Residential address becomes the user's primary address.
  update public.addresses set is_primary = false where user_id = v_uid and is_primary;
  insert into public.addresses (user_id, label, address_line, area_id, landmark, is_primary)
  values (v_uid, 'Home', p_address_line, p_area_id, nullif(trim(p_landmark), ''), true)
  returning id into v_address_id;

  -- Also keep the legal name on the private row.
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
revoke all on function public.submit_identity_verification(text, text, text, text, text, text, integer, text, boolean, text) from public, anon;
grant execute on function public.submit_identity_verification(text, text, text, text, text, text, integer, text, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: admin decision on a pending submission. Audited.
-- The audit log records the decision only, never CNIC numbers or documents.
-- -----------------------------------------------------------------------------
create function public.admin_review_identity(
  p_user_id uuid,
  p_decision public.verification_status,
  p_note text default null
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
      review_note = nullif(trim(p_note), '')
  where user_id = p_user_id;

  perform private.log_admin_action(
    'identity.review', 'identity_verifications', p_user_id::text,
    jsonb_build_object('status', v_before),
    jsonb_build_object('status', p_decision),
    nullif(trim(p_note), '')
  );
end;
$$;
revoke all on function public.admin_review_identity(uuid, public.verification_status, text) from public, anon;
grant execute on function public.admin_review_identity(uuid, public.verification_status, text) to authenticated;

-- An admin may also revoke an earlier approval (e.g. a fraud report). Audited.
create function public.admin_revoke_identity(p_user_id uuid, p_reason text)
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

  update public.identity_verifications
  set status = 'resubmission_required', reviewed_by = (select auth.uid()), reviewed_at = now(), review_note = trim(p_reason)
  where user_id = p_user_id and status = 'verified';
  if not found then
    raise exception 'User is not currently verified' using errcode = '55000';
  end if;

  perform private.log_admin_action(
    'identity.revoke', 'identity_verifications', p_user_id::text,
    jsonb_build_object('status', 'verified'),
    jsonb_build_object('status', 'resubmission_required'),
    trim(p_reason)
  );
end;
$$;
revoke all on function public.admin_revoke_identity(uuid, text) from public, anon;
grant execute on function public.admin_revoke_identity(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: an admin reveals the full CNIC of one submission. Every reveal is
-- audited (the audit row never contains the number itself).
-- -----------------------------------------------------------------------------
create function public.admin_reveal_cnic(p_user_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_cnic text;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;

  select extensions.pgp_sym_decrypt(cnic_ciphertext, private.cnic_key())
    into v_cnic
  from private.identity_cnic
  where user_id = p_user_id;

  if v_cnic is null then
    raise exception 'No CNIC on file for this user' using errcode = 'P0002';
  end if;

  perform private.log_admin_action('identity.cnic_viewed', 'identity_verifications', p_user_id::text);
  return v_cnic;
end;
$$;
revoke all on function public.admin_reveal_cnic(uuid) from public, anon;
grant execute on function public.admin_reveal_cnic(uuid) to authenticated;
