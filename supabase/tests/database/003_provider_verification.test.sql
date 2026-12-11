-- pgTAP tests for migration 3: profiles, listing gate, professional credentials,
-- police verification, suspension, badges. All identities are DUMMY data.
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

-- Fixtures ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'cust@test.local',  '{"display_name":"Cust"}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'help@test.local',  '{"display_name":"Helper","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'nurse@test.local', '{"display_name":"Nurse","signup_role":"nurse"}', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-8444-444444444444', 'root@test.local',  '{"display_name":"Root"}', 'authenticated', 'authenticated');
insert into public.user_roles (user_id, role) values ('44444444-4444-4444-8444-444444444444', 'admin');

insert into public.cities (slug, name) values ('test-city', 'Test City');
insert into public.areas (city_id, slug, name) select id, 'test-area', 'Test Area' from public.cities where slug = 'test-city';

create function pg_temp.make_verified(p_uid uuid) returns void language sql as $$
  with a as (
    insert into public.addresses (user_id, address_line, area_id, is_primary)
    values (p_uid, 'House 1, Test Street', (select id from public.areas where slug = 'test-area'), true)
    returning id
  )
  insert into public.identity_verifications (user_id, full_legal_name, cnic_masked, cnic_front_path, cnic_back_path,
    photo_path, residential_address_id, consent_given_at, consent_version, status)
  select p_uid, 'Dummy Person', '00000-*******-0', p_uid || '/f.jpg', p_uid || '/b.jpg', p_uid || '/p.jpg', a.id, now(), 'test', 'verified'
  from a;
$$;

insert into storage.objects (bucket_id, name, owner_id) values
  ('professional-documents', '33333333-3333-4333-8333-333333333333/pnmc.pdf', '33333333-3333-4333-8333-333333333333'),
  ('police-documents',       '22222222-2222-4222-8222-222222222222/cc.pdf',   '22222222-2222-4222-8222-222222222222');

-- Profile rows -------------------------------------------------------------------
select is((select count(*)::int from public.seeker_profiles where user_id = '11111111-1111-4111-8111-111111111111'), 1,
  'customers get a seeker profile');
select is((select count(*)::int from public.provider_profiles where user_id = '33333333-3333-4333-8333-333333333333'), 1,
  'providers get a provider profile');
select ok(
  (select bool_and(b.public = false) from storage.buckets b where b.id in ('professional-documents', 'police-documents')),
  'provider document buckets are private');

-- Anonymous visitors -------------------------------------------------------------
set local role anon;
select ok((select count(*) from public.cities) > 0, 'anon can read active cities (regression: no private-schema error)');
select is((select count(*)::int from public.provider_profiles where user_id = '33333333-3333-4333-8333-333333333333'), 0,
  'unlisted providers are invisible to anon');
select throws_ok($$select * from public.seeker_profiles$$, '42501', null, 'anon cannot read seeker profiles');
select throws_ok($$select * from public.professional_credentials$$, '42501', null, 'anon cannot read credentials');
reset role;

-- Nurse (identity NOT verified yet) ------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);

select throws_ok($$update public.provider_profiles set is_listed = true$$,
  'GS001', null, 'an identity-unverified provider cannot list themselves');
select throws_ok($$update public.provider_profiles set rating_avg = 5$$,
  '42501', null, 'providers cannot write their own rating');

select lives_ok($$select public.submit_professional_credential(
    'nursing_registration', 'PNMC registration (dummy)', 'PNMC', 'DUMMY-0001', '2020-01-01', null,
    null, null, null, null, '33333333-3333-4333-8333-333333333333/pnmc.pdf')$$,
  'a nurse can submit a nursing registration');
select is((select status::text from public.professional_credentials), 'pending', 'new credentials are pending');
select throws_ok($$select public.submit_professional_credential(
    'nursing_registration', 'Stolen', 'PNMC', 'X-1', null, null, null, null, null, null,
    '22222222-2222-4222-8222-222222222222/cc.pdf')$$,
  '42501', null, 'cannot reference a document in another user''s folder');
select throws_ok($$update public.professional_credentials set status = 'verified'$$,
  '42501', null, 'providers cannot verify their own credentials');
select throws_ok($$select public.submit_police_evidence('PKM', 'Lahore', 'X-1', '2024-01-01', null,
    '33333333-3333-4333-8333-333333333333/none.pdf')$$,
  '22023', null, 'police submission needs an uploaded document');

-- House helper ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select throws_ok($$select public.submit_professional_credential(
    'nursing_registration', 'Fake', 'PNMC', 'X-2', null, null, null, null, null, null, null)$$,
  '42501', null, 'a house helper cannot submit nursing credentials');
select lives_ok($$select public.submit_professional_credential(
    'experience_reference', 'Cook for 5 years', null, null, null, null, 'Dummy Employer', '+923001231234', 'Former employer', 5::smallint, null)$$,
  'a house helper can submit an experience reference');
select is((select count(*)::int from public.professional_credentials), 1, 'providers see only their own credentials');
select is(public.submit_police_evidence('Police Khidmat Markaz (dummy)', 'Lahore', 'DUMMY-CC-1', '2024-06-01', null,
    '22222222-2222-4222-8222-222222222222/cc.pdf'), 'submitted'::public.police_verification_status,
  'a provider can submit a police certificate');
select throws_ok($$select public.submit_police_evidence('PKM', 'Lahore', 'DUMMY-CC-2', '2024-06-01', null,
    '22222222-2222-4222-8222-222222222222/cc.pdf')$$,
  '55000', null, 'cannot resubmit police verification while it is under review');
select is((select count(*)::int from storage.objects where bucket_id = 'police-documents'
           and name = '22222222-2222-4222-8222-222222222222/cc.pdf'), 1, 'owner can see own police document');
select ok(private.is_document_referenced('police-documents', '22222222-2222-4222-8222-222222222222/cc.pdf'),
  'a document referenced by a verification record is protected from owner deletion');

-- Customer -------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$select public.submit_police_evidence('PKM', 'Lahore', 'X-1', '2024-01-01', null, 'a/b.pdf')$$,
  '42501', null, 'customers cannot submit police verification');
select throws_ok($$select public.admin_set_suspended('33333333-3333-4333-8333-333333333333', true, 'no reason at all')$$,
  '42501', null, 'non-admins cannot suspend users');

-- Admin ----------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select lives_ok($$select public.admin_review_credential(
    (select id from public.professional_credentials where credential_type = 'nursing_registration'), 'verified',
    null, 'Checked on the council online register (dummy)')$$,
  'admin can verify a credential');
select ok(private.has_verified_credential('33333333-3333-4333-8333-333333333333', array['nursing_registration']::public.credential_type[]),
  'nurse now holds a verified registration');
select throws_ok($$select public.admin_review_police_verification('22222222-2222-4222-8222-222222222222', 'rejected')$$,
  '22023', null, 'rejecting police verification needs a reason');
select lives_ok($$select public.admin_review_police_verification('22222222-2222-4222-8222-222222222222', 'completed',
    'Certificate number checked with the issuing authority (dummy)')$$,
  'admin can complete a police verification after confirming it');
select is(private.identity_status('22222222-2222-4222-8222-222222222222'), 'not_submitted'::public.verification_status,
  'police verification does not touch identity verification (separate tracks)');
select is((select count(*)::int from public.admin_audit_logs where action in ('credential.review', 'police.review')), 2,
  'credential and police decisions are audited');

-- Listing once identity-verified ----------------------------------------------------
reset role;
select pg_temp.make_verified('33333333-3333-4333-8333-333333333333');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select lives_ok($$update public.provider_profiles set is_listed = true, headline = 'Registered nurse'$$,
  'a verified provider can list their profile');

set local role anon;
select is((select count(*)::int from public.provider_profiles where user_id = '33333333-3333-4333-8333-333333333333'), 1,
  'listed + verified providers are public');
select results_eq(
  $$select identity_verified, police_verified, verified_credentials from public.get_provider_badges('33333333-3333-4333-8333-333333333333')$$,
  $$values (true, false, array['nursing_registration']::public.credential_type[])$$,
  'public badges expose only booleans and credential types');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select public.admin_set_suspended('33333333-3333-4333-8333-333333333333', true, 'Dummy suspension for test');
set local role anon;
select is((select count(*)::int from public.provider_profiles where user_id = '33333333-3333-4333-8333-333333333333'), 0,
  'suspended providers disappear from the marketplace');
reset role;

select * from finish();
rollback;
