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
