-- =============================================================================
-- GharSaathi — Migration 3: seeker/provider profiles, account suspension and
-- the two provider-only verification tracks.
--
-- Three verification tracks are deliberately SEPARATE tables with separate
-- statuses, documents, buckets and admin actions:
--   1. identity_verifications   (migration 2) — CNIC, everyone.
--   2. professional_credentials (here)        — experience/references for house
--      helpers; qualifications + registration for nurses and physiotherapists.
--   3. police_verifications     (here)        — a police character certificate
--      the provider obtained themselves. GharSaathi staff only check the
--      document; this is NOT a police check performed by GharSaathi.
-- =============================================================================

create type public.credential_type as enum (
  'experience_reference',        -- house helpers: previous employer reference
  'nursing_degree',              -- e.g. BSN / diploma in nursing
  'nursing_registration',        -- e.g. PNMC registration
  'physiotherapy_degree',        -- e.g. DPT
  'physiotherapy_registration',  -- provincial / council registration where applicable
  'other_certificate'
);

create type public.provider_gender as enum ('female', 'male', 'other');

-- -----------------------------------------------------------------------------
-- Account suspension (admin-controlled; not in the column UPDATE grant).
-- -----------------------------------------------------------------------------
alter table public.profiles
  add column suspended_at      timestamptz,
  add column suspension_reason text check (char_length(suspension_reason) <= 500);

-- -----------------------------------------------------------------------------
-- Generic helpers
-- -----------------------------------------------------------------------------
create function private.user_has_any_role(p_user_id uuid, p_roles public.app_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.user_roles where user_id = p_user_id and role = any (p_roles)
  );
$$;

create function private.is_active_account(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.profiles where id = p_user_id and suspended_at is null);
$$;

revoke all on function private.user_has_any_role(uuid, public.app_role[]) from public;
revoke all on function private.is_active_account(uuid) from public;
grant execute on function private.user_has_any_role(uuid, public.app_role[]) to authenticated;
grant execute on function private.is_active_account(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- Seeker (customer) profile — household context. Private to the owner, admins
-- and (from migration 5) providers with a confirmed booking.
-- -----------------------------------------------------------------------------
create table public.seeker_profiles (
  user_id             uuid primary key references auth.users (id) on delete cascade,
  household_size      smallint check (household_size between 1 and 30),
  has_elderly         boolean not null default false,
  has_children        boolean not null default false,
  has_pets            boolean not null default false,
  care_notes          text check (char_length(care_notes) <= 1000),
  preferred_languages text[] not null default '{}' check (cardinality(preferred_languages) <= 10),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create trigger seeker_profiles_set_updated_at
  before update on public.seeker_profiles
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Provider profile — the public marketplace card (only once listed AND
-- identity-verified AND not suspended).
-- -----------------------------------------------------------------------------
create table public.provider_profiles (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  headline          text not null default '' check (char_length(headline) <= 120),
  bio               text check (char_length(bio) <= 2000),
  years_experience  smallint not null default 0 check (years_experience between 0 and 60),
  languages         text[] not null default '{}' check (cardinality(languages) <= 10),
  gender            public.provider_gender,
  accepts_live_in   boolean not null default false,
  accepts_permanent boolean not null default false,
  is_listed         boolean not null default false,
  listed_at         timestamptz,
  -- Maintained by triggers (reviews migration); never client-writable.
  rating_avg        numeric(3, 2) not null default 0 check (rating_avg between 0 and 5),
  rating_count      integer not null default 0 check (rating_count >= 0),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index provider_profiles_listed_idx on public.provider_profiles (is_listed) where is_listed;

create trigger provider_profiles_set_updated_at
  before update on public.provider_profiles
  for each row execute function private.set_updated_at();

-- A provider can only switch listing ON when identity-verified and active.
create function private.guard_provider_listing()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.is_listed and (tg_op = 'INSERT' or not old.is_listed) then
    if not private.is_identity_verified(new.user_id) then
      raise exception 'Identity verification is required before listing your profile'
        using errcode = 'GS001';
    end if;
    if not private.is_active_account(new.user_id) then
      raise exception 'Suspended accounts cannot be listed' using errcode = '42501';
    end if;
    new.listed_at := now();
  elsif not new.is_listed then
    new.listed_at := null;
  end if;
  return new;
end;
$$;

create trigger provider_profiles_guard_listing
  before insert or update of is_listed on public.provider_profiles
  for each row execute function private.guard_provider_listing();

-- Public visibility of a provider: listed, identity-verified, active, and still
-- holding a provider role.
create function private.is_provider_public(p_user_id uuid)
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
      and p.suspended_at is null
      and private.is_identity_verified(p_user_id)
      and private.user_has_any_role(p_user_id, array['house_helper', 'nurse', 'physiotherapist']::public.app_role[])
  );
$$;

-- anon needs to evaluate this one helper inside public read policies.
grant usage on schema private to anon;
revoke all on function private.is_provider_public(uuid) from public;
grant execute on function private.is_provider_public(uuid) to anon, authenticated;

-- Profiles of public providers are visible to everyone (display-safe columns
-- only: name, avatar, city/area — nothing private lives in `profiles`).
create policy "profiles: public providers readable" on public.profiles
  for select to anon, authenticated
  using (private.is_provider_public(id));
grant select on public.profiles to anon;

-- -----------------------------------------------------------------------------
-- Create the matching profile row whenever a role is granted.
-- -----------------------------------------------------------------------------
create function private.handle_new_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.role = 'customer' then
    insert into public.seeker_profiles (user_id) values (new.user_id) on conflict do nothing;
  elsif new.role in ('house_helper', 'nurse', 'physiotherapist') then
    insert into public.provider_profiles (user_id) values (new.user_id) on conflict do nothing;
  end if;
  return new;
end;
$$;

create trigger user_roles_create_profile
  after insert on public.user_roles
  for each row execute function private.handle_new_role();

-- Backfill for users created before this migration (insert-only, no overwrite).
insert into public.seeker_profiles (user_id)
  select user_id from public.user_roles where role = 'customer'
  on conflict do nothing;
insert into public.provider_profiles (user_id)
  select distinct user_id from public.user_roles where role in ('house_helper', 'nurse', 'physiotherapist')
  on conflict do nothing;

-- -----------------------------------------------------------------------------
-- RLS: seeker_profiles / provider_profiles
-- -----------------------------------------------------------------------------
alter table public.seeker_profiles   enable row level security;
alter table public.provider_profiles enable row level security;

create policy "seeker_profiles: owner or admin read" on public.seeker_profiles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "seeker_profiles: owner update" on public.seeker_profiles
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "provider_profiles: public read" on public.provider_profiles
  for select to anon, authenticated
  using (private.is_provider_public(user_id));
create policy "provider_profiles: owner or admin read" on public.provider_profiles
  for select to authenticated
  using (user_id = (select auth.uid()) or (select private.is_admin()));
create policy "provider_profiles: owner update" on public.provider_profiles
  for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.seeker_profiles from anon;
revoke insert, update, delete, truncate on public.seeker_profiles, public.provider_profiles from anon, authenticated;
grant select on public.provider_profiles to anon;
grant update (household_size, has_elderly, has_children, has_pets, care_notes, preferred_languages)
  on public.seeker_profiles to authenticated;
grant update (headline, bio, years_experience, languages, gender, accepts_live_in, accepts_permanent, is_listed)
  on public.provider_profiles to authenticated;

-- -----------------------------------------------------------------------------
-- Private document buckets for the two provider tracks + a public avatar bucket.
-- Path convention everywhere: {user_id}/{random}.{ext}
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('professional-documents', 'professional-documents', false, 5242880,
   array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('police-documents', 'police-documents', false, 5242880,
   array['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  ('avatars', 'avatars', true, 2097152,
   array['image/jpeg', 'image/png', 'image/webp']);

-- -----------------------------------------------------------------------------
-- Professional credentials (one row per document / reference).
-- -----------------------------------------------------------------------------
create table public.professional_credentials (
  id                     uuid primary key default gen_random_uuid(),
  provider_id            uuid not null references auth.users (id) on delete cascade,
  credential_type        public.credential_type not null,
  title                  text not null check (char_length(title) between 2 and 150),
  issuing_body           text check (char_length(issuing_body) <= 150),
  registration_number    text check (char_length(registration_number) <= 60),
  issued_on              date,
  expires_on             date,
  reference_name         text check (char_length(reference_name) between 2 and 100),
  reference_phone        text check (reference_phone ~ '^\+923[0-9]{9}$'),
  reference_relationship text check (char_length(reference_relationship) <= 100),
  experience_years       smallint check (experience_years between 0 and 60),
  document_path          text,
  status                 public.verification_status not null default 'pending',
  submitted_at           timestamptz not null default now(),
  reviewed_by            uuid references auth.users (id) on delete set null,
  reviewed_at            timestamptz,
  review_note            text check (char_length(review_note) <= 1000),
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  check (expires_on is null or issued_on is null or expires_on > issued_on),
  -- A reference needs a contactable person; formal credentials need a document.
  check (credential_type <> 'experience_reference' or (reference_name is not null and reference_phone is not null)),
  check (credential_type = 'experience_reference' or document_path is not null),
  check (credential_type not in ('nursing_registration', 'physiotherapy_registration')
         or (registration_number is not null and issuing_body is not null))
);
create index professional_credentials_provider_idx on public.professional_credentials (provider_id);
create index professional_credentials_review_idx on public.professional_credentials (status, submitted_at);

create trigger professional_credentials_set_updated_at
  before update on public.professional_credentials
  for each row execute function private.set_updated_at();

create function private.has_verified_credential(p_user_id uuid, p_types public.credential_type[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.professional_credentials
    where provider_id = p_user_id
      and credential_type = any (p_types)
      and status = 'verified'
      and (expires_on is null or expires_on >= (now() at time zone 'Asia/Karachi')::date)
  );
$$;
revoke all on function private.has_verified_credential(uuid, public.credential_type[]) from public;
grant execute on function private.has_verified_credential(uuid, public.credential_type[]) to anon, authenticated;

-- Which provider role may submit which credential type.
create function private.credential_allowed_for(p_user_id uuid, p_type public.credential_type)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_type in ('nursing_degree', 'nursing_registration')
      then private.user_has_any_role(p_user_id, array['nurse']::public.app_role[])
    when p_type in ('physiotherapy_degree', 'physiotherapy_registration')
      then private.user_has_any_role(p_user_id, array['physiotherapist']::public.app_role[])
    else private.user_has_any_role(p_user_id, array['house_helper', 'nurse', 'physiotherapist']::public.app_role[])
  end;
$$;
revoke all on function private.credential_allowed_for(uuid, public.credential_type) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- Police character certificate (one current record per provider).
-- -----------------------------------------------------------------------------
create table public.police_verifications (
  provider_id        uuid primary key references auth.users (id) on delete cascade,
  certificate_number text not null check (char_length(certificate_number) between 3 and 60),
  issuing_authority  text not null check (char_length(issuing_authority) between 2 and 150),
  issuing_district   text not null check (char_length(issuing_district) between 2 and 80),
  issued_on          date not null,
  document_path      text not null,
  status             public.verification_status not null default 'pending',
  submission_count   integer not null default 1,
  submitted_at       timestamptz not null default now(),
  reviewed_by        uuid references auth.users (id) on delete set null,
  reviewed_at        timestamptz,
  review_note        text check (char_length(review_note) <= 1000),
  updated_at         timestamptz not null default now()
);
create index police_verifications_review_idx on public.police_verifications (status, submitted_at);

create trigger police_verifications_set_updated_at
  before update on public.police_verifications
  for each row execute function private.set_updated_at();

-- True when a stored file is referenced by any verification record (so the
-- owner must not delete it — it is review evidence).
create function private.is_document_referenced(p_bucket text, p_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_bucket
    when 'professional-documents' then exists (
      select 1 from public.professional_credentials where document_path = p_name)
    when 'police-documents' then exists (
      select 1 from public.police_verifications where document_path = p_name)
    else false
  end;
$$;

revoke all on function private.is_document_referenced(text, text) from public;
grant execute on function private.is_document_referenced(text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RLS: credentials / police
-- -----------------------------------------------------------------------------
alter table public.professional_credentials enable row level security;
alter table public.police_verifications     enable row level security;

create policy "professional_credentials: owner or admin read" on public.professional_credentials
  for select to authenticated
  using (provider_id = (select auth.uid()) or (select private.is_admin()));
-- Owners may withdraw a credential that is not verified.
create policy "professional_credentials: owner withdraw unverified" on public.professional_credentials
  for delete to authenticated
  using (provider_id = (select auth.uid()) and status <> 'verified');

create policy "police_verifications: owner or admin read" on public.police_verifications
  for select to authenticated
  using (provider_id = (select auth.uid()) or (select private.is_admin()));

revoke all on public.professional_credentials, public.police_verifications from anon;
revoke insert, update, truncate on public.professional_credentials, public.police_verifications from authenticated;
revoke delete on public.police_verifications from authenticated;

-- -----------------------------------------------------------------------------
-- Storage policies for the two private provider buckets.
-- -----------------------------------------------------------------------------
create policy "provider-documents: owner upload" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('professional-documents', 'police-documents')
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and private.user_has_any_role((select auth.uid()), array['house_helper', 'nurse', 'physiotherapist']::public.app_role[])
  );

create policy "provider-documents: owner or admin read" on storage.objects
  for select to authenticated
  using (
    bucket_id in ('professional-documents', 'police-documents')
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_admin()))
  );

create policy "provider-documents: owner delete unreferenced" on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('professional-documents', 'police-documents')
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and not private.is_document_referenced(bucket_id, name)
  );

-- Avatars: public bucket (served by URL); owners manage their own folder.
create policy "avatars: owner upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: owner update" on storage.objects
  for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatars: owner delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- -----------------------------------------------------------------------------
-- Shared check: a document path is in the caller's folder and was uploaded.
-- -----------------------------------------------------------------------------
create function private.assert_own_upload(p_bucket text, p_path text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_path is null or split_part(p_path, '/', 1) <> (select auth.uid())::text then
    raise exception 'Document path must be inside your own folder' using errcode = '42501';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = p_bucket and name = p_path) then
    raise exception 'Document % has not been uploaded', p_path using errcode = '22023';
  end if;
end;
$$;
revoke all on function private.assert_own_upload(text, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- RPC: submit a professional credential.
-- -----------------------------------------------------------------------------
create function public.submit_professional_credential(
  p_credential_type        public.credential_type,
  p_title                  text,
  p_issuing_body           text default null,
  p_registration_number    text default null,
  p_issued_on              date default null,
  p_expires_on             date default null,
  p_reference_name         text default null,
  p_reference_phone        text default null,
  p_reference_relationship text default null,
  p_experience_years       smallint default null,
  p_document_path          text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id uuid;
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
  if p_issued_on is not null and p_issued_on > (now() at time zone 'Asia/Karachi')::date then
    raise exception 'Issue date cannot be in the future' using errcode = '22023';
  end if;
  if p_document_path is not null then
    perform private.assert_own_upload('professional-documents', p_document_path);
  end if;

  insert into public.professional_credentials (
    provider_id, credential_type, title, issuing_body, registration_number, issued_on, expires_on,
    reference_name, reference_phone, reference_relationship, experience_years, document_path
  ) values (
    v_uid, p_credential_type, trim(p_title), nullif(trim(p_issuing_body), ''), nullif(trim(p_registration_number), ''),
    p_issued_on, p_expires_on, nullif(trim(p_reference_name), ''), p_reference_phone,
    nullif(trim(p_reference_relationship), ''), p_experience_years, p_document_path
  )
  returning id into v_id;

  return v_id;
end;
$$;
revoke all on function public.submit_professional_credential(public.credential_type, text, text, text, date, date, text, text, text, smallint, text) from public, anon;
grant execute on function public.submit_professional_credential(public.credential_type, text, text, text, date, date, text, text, text, smallint, text) to authenticated;

-- RPC: admin decides on a credential. Pending → any decision; verified →
-- rejected/resubmission_required (revocation). Audited.
create function public.admin_review_credential(
  p_credential_id uuid,
  p_decision public.verification_status,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.professional_credentials;
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_decision not in ('verified', 'rejected', 'resubmission_required') then
    raise exception 'Invalid decision %', p_decision using errcode = '22023';
  end if;
  if p_decision <> 'verified' and (p_note is null or char_length(trim(p_note)) < 5) then
    raise exception 'A reason is required when rejecting or requesting resubmission' using errcode = '22023';
  end if;

  select * into v_row from public.professional_credentials where id = p_credential_id for update;
  if v_row.id is null then
    raise exception 'Credential not found' using errcode = 'P0002';
  end if;
  if v_row.provider_id = (select auth.uid()) then
    raise exception 'Admins cannot review their own credentials' using errcode = '42501';
  end if;
  if not (v_row.status = 'pending' or (v_row.status = 'verified' and p_decision <> 'verified')) then
    raise exception 'Credential cannot move from % to %', v_row.status, p_decision using errcode = '55000';
  end if;

  update public.professional_credentials
  set status = p_decision, reviewed_by = (select auth.uid()), reviewed_at = now(),
      review_note = nullif(trim(p_note), '')
  where id = p_credential_id;

  perform private.log_admin_action(
    'credential.review', 'professional_credentials', p_credential_id::text,
    jsonb_build_object('status', v_row.status, 'type', v_row.credential_type),
    jsonb_build_object('status', p_decision, 'type', v_row.credential_type),
    nullif(trim(p_note), '')
  );
end;
$$;
revoke all on function public.admin_review_credential(uuid, public.verification_status, text) from public, anon;
grant execute on function public.admin_review_credential(uuid, public.verification_status, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: submit (or resubmit) a police character certificate.
-- -----------------------------------------------------------------------------
create function public.submit_police_verification(
  p_certificate_number text,
  p_issuing_authority  text,
  p_issuing_district   text,
  p_issued_on          date,
  p_document_path      text
)
returns public.verification_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_current public.verification_status;
begin
  if v_uid is null then
    raise exception 'Not authenticated' using errcode = '42501';
  end if;
  if not private.user_has_any_role(v_uid, array['house_helper', 'nurse', 'physiotherapist']::public.app_role[]) then
    raise exception 'Only providers submit police certificates' using errcode = '42501';
  end if;
  if not private.is_active_account(v_uid) then
    raise exception 'Account is suspended' using errcode = '42501';
  end if;
  if p_issued_on is null or p_issued_on > (now() at time zone 'Asia/Karachi')::date then
    raise exception 'Issue date is required and cannot be in the future' using errcode = '22023';
  end if;

  select status into v_current from public.police_verifications where provider_id = v_uid;
  if v_current in ('pending', 'verified') then
    raise exception 'Police verification is already %', v_current using errcode = '55000';
  end if;

  perform private.assert_own_upload('police-documents', p_document_path);

  insert into public.police_verifications as pv (
    provider_id, certificate_number, issuing_authority, issuing_district, issued_on, document_path
  ) values (
    v_uid, trim(p_certificate_number), trim(p_issuing_authority), trim(p_issuing_district), p_issued_on, p_document_path
  )
  on conflict (provider_id) do update set
    certificate_number = excluded.certificate_number,
    issuing_authority  = excluded.issuing_authority,
    issuing_district   = excluded.issuing_district,
    issued_on          = excluded.issued_on,
    document_path      = excluded.document_path,
    status             = 'pending',
    submission_count   = pv.submission_count + 1,
    submitted_at       = now(),
    reviewed_by        = null,
    reviewed_at        = null,
    review_note        = null;

  return 'pending';
end;
$$;
revoke all on function public.submit_police_verification(text, text, text, date, text) from public, anon;
grant execute on function public.submit_police_verification(text, text, text, date, text) to authenticated;

create function public.admin_review_police_verification(
  p_provider_id uuid,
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
  if p_provider_id = (select auth.uid()) then
    raise exception 'Admins cannot review their own police verification' using errcode = '42501';
  end if;
  if p_decision not in ('verified', 'rejected', 'resubmission_required') then
    raise exception 'Invalid decision %', p_decision using errcode = '22023';
  end if;
  if p_decision <> 'verified' and (p_note is null or char_length(trim(p_note)) < 5) then
    raise exception 'A reason is required when rejecting or requesting resubmission' using errcode = '22023';
  end if;

  select status into v_before from public.police_verifications where provider_id = p_provider_id for update;
  if v_before is null then
    raise exception 'No police verification submission for this provider' using errcode = 'P0002';
  end if;
  if not (v_before = 'pending' or (v_before = 'verified' and p_decision <> 'verified')) then
    raise exception 'Police verification cannot move from % to %', v_before, p_decision using errcode = '55000';
  end if;

  update public.police_verifications
  set status = p_decision, reviewed_by = (select auth.uid()), reviewed_at = now(),
      review_note = nullif(trim(p_note), '')
  where provider_id = p_provider_id;

  perform private.log_admin_action(
    'police.review', 'police_verifications', p_provider_id::text,
    jsonb_build_object('status', v_before), jsonb_build_object('status', p_decision),
    nullif(trim(p_note), '')
  );
end;
$$;
revoke all on function public.admin_review_police_verification(uuid, public.verification_status, text) from public, anon;
grant execute on function public.admin_review_police_verification(uuid, public.verification_status, text) to authenticated;

-- -----------------------------------------------------------------------------
-- RPC: admin suspends / reinstates an account. Audited.
-- -----------------------------------------------------------------------------
create function public.admin_set_suspended(p_user_id uuid, p_suspend boolean, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_admin() then
    raise exception 'Admin privileges required' using errcode = '42501';
  end if;
  if p_user_id = (select auth.uid()) then
    raise exception 'Admins cannot suspend themselves' using errcode = '42501';
  end if;
  if p_reason is null or char_length(trim(p_reason)) < 5 then
    raise exception 'A reason is required' using errcode = '22023';
  end if;

  update public.profiles
  set suspended_at = case when p_suspend then now() else null end,
      suspension_reason = case when p_suspend then trim(p_reason) else null end
  where id = p_user_id;
  if not found then
    raise exception 'User not found' using errcode = 'P0002';
  end if;

  perform private.log_admin_action(
    case when p_suspend then 'user.suspend' else 'user.reinstate' end,
    'profiles', p_user_id::text, null, jsonb_build_object('suspended', p_suspend), trim(p_reason)
  );
end;
$$;
revoke all on function public.admin_set_suspended(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_suspended(uuid, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- Public trust badges for a listed provider (booleans only — no documents,
-- numbers or dates leak).
-- -----------------------------------------------------------------------------
create function public.get_provider_badges(p_provider_id uuid)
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
    exists (select 1 from public.police_verifications
            where provider_id = p_provider_id and status = 'verified'),
    coalesce((
      select array_agg(distinct credential_type order by credential_type)
      from public.professional_credentials
      where provider_id = p_provider_id and status = 'verified'
        and (expires_on is null or expires_on >= (now() at time zone 'Asia/Karachi')::date)
    ), '{}')
  where private.is_provider_public(p_provider_id)
     or p_provider_id = (select auth.uid());
$$;
revoke all on function public.get_provider_badges(uuid) from public;
grant execute on function public.get_provider_badges(uuid) to anon, authenticated;
