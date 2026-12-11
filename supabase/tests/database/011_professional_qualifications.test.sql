-- pgTAP tests for migration 12: professional qualification verification.
-- All identities, registration numbers and documents are DUMMY test data.
begin;
create extension if not exists pgtap with schema extensions;
select plan(47);

-- Fixtures ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'cust@test.local',   '{"display_name":"Cust"}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'help@test.local',   '{"display_name":"Helper","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'nurse@test.local',  '{"display_name":"Nurse","signup_role":"nurse"}', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-8444-444444444444', 'root@test.local',   '{"display_name":"Root"}', 'authenticated', 'authenticated'),
  ('55555555-5555-4555-8555-555555555555', 'physio@test.local', '{"display_name":"Physio","signup_role":"physiotherapist"}', 'authenticated', 'authenticated'),
  ('66666666-6666-4666-8666-666666666666', 'adminnurse@test.local', '{"display_name":"AdminNurse","signup_role":"nurse"}', 'authenticated', 'authenticated');
insert into public.user_roles (user_id, role) values
  ('44444444-4444-4444-8444-444444444444', 'admin'),
  ('66666666-6666-4666-8666-666666666666', 'admin');

insert into public.cities (slug, name) values ('test-city', 'Test City');
create function pg_temp.make_public(p_uid uuid) returns void language sql as $$
  with a as (
    insert into public.addresses (user_id, address_line, city_id, area_name, is_primary)
    values (p_uid, 'House 1, Test Street', (select id from public.cities where slug = 'test-city'), 'Test Town', true)
    returning id
  )
  insert into public.identity_verifications (user_id, full_legal_name, cnic_masked, cnic_front_path, cnic_back_path,
    photo_path, residential_address_id, consent_given_at, consent_version, status)
  select p_uid, 'Dummy Person', '00000-*******-0', p_uid || '/f.jpg', p_uid || '/b.jpg', p_uid || '/p.jpg', a.id, now(), 'test', 'verified'
  from a;
  update public.provider_profiles set is_listed = true where user_id = p_uid;
$$;
select pg_temp.make_public('33333333-3333-4333-8333-333333333333');
select pg_temp.make_public('55555555-5555-4555-8555-555555555555');

insert into storage.objects (bucket_id, name, owner_id) values
  ('professional-documents', '33333333-3333-4333-8333-333333333333/bsn.pdf', '33333333-3333-4333-8333-333333333333'),
  ('professional-documents', '33333333-3333-4333-8333-333333333333/transcript.pdf', '33333333-3333-4333-8333-333333333333'),
  ('professional-documents', '33333333-3333-4333-8333-333333333333/pnmc.pdf', '33333333-3333-4333-8333-333333333333'),
  ('professional-documents', '33333333-3333-4333-8333-333333333333/bsn-clear.pdf', '33333333-3333-4333-8333-333333333333'),
  ('professional-documents', '55555555-5555-4555-8555-555555555555/dpt.pdf', '55555555-5555-4555-8555-555555555555'),
  ('professional-documents', '66666666-6666-4666-8666-666666666666/bsn.pdf', '66666666-6666-4666-8666-666666666666');

create temp table t_cat as select id, slug from public.service_categories;
grant select on t_cat to authenticated, anon;

-- Catalogue rules -----------------------------------------------------------------
select is((select required_credentials from public.service_categories where slug = 'nursing'),
  array['nursing_degree', 'nursing_registration']::public.credential_type[],
  'nursing needs BOTH a verified qualification and a verified registration');
select is((select required_credentials from public.service_categories where slug = 'physiotherapy'),
  array['physiotherapy_degree']::public.credential_type[],
  'physiotherapy needs a verified qualification (registration where applicable)');

-- Nurse submits -------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);

select throws_ok($$select public.submit_professional_credential('nursing_degree', 'BSc Nursing (dummy)',
    p_issued_on => '2018-06-30', p_document_path => '33333333-3333-4333-8333-333333333333/bsn.pdf',
    p_qualification_level => 'bachelors')$$,
  '22023', null, 'a qualification needs the institution');
select throws_ok($$select public.submit_professional_credential('nursing_degree', 'BSc Nursing (dummy)',
    p_issued_on => '2018-06-30', p_document_path => '33333333-3333-4333-8333-333333333333/bsn.pdf',
    p_institution => 'Dummy College')$$,
  '22023', null, 'a qualification needs the level');
select throws_ok($$select public.submit_professional_credential('nursing_degree', 'BSc Nursing (dummy)',
    p_issued_on => '2018-06-30', p_document_path => '55555555-5555-4555-8555-555555555555/dpt.pdf',
    p_institution => 'Dummy College', p_qualification_level => 'bachelors')$$,
  '42501', null, 'cannot attach another provider''s document');
select throws_ok($$select public.submit_professional_credential('nursing_degree', 'BSc Nursing (dummy)',
    p_issued_on => '2018-06-30', p_document_path => '33333333-3333-4333-8333-333333333333/bsn.pdf',
    p_institution => 'Dummy College', p_qualification_level => 'bachelors', p_specialties => array['sports-rehab'])$$,
  '22023', null, 'a nurse cannot claim a physiotherapy specialty');
select throws_ok($$select public.submit_professional_credential('nursing_degree', 'BSc Nursing (dummy)',
    p_issued_on => '2018-06-30', p_document_path => '33333333-3333-4333-8333-333333333333/bsn.pdf',
    p_institution => 'Dummy College', p_qualification_level => 'bachelors', p_specialties => array['brain-surgery'])$$,
  '22023', null, 'unknown specialties are refused');
select throws_ok($$select public.submit_professional_credential('nursing_degree', 'BSc Nursing (dummy)',
    p_issued_on => '2018-06-30', p_expires_on => current_date - 1,
    p_document_path => '33333333-3333-4333-8333-333333333333/bsn.pdf',
    p_institution => 'Dummy College', p_qualification_level => 'bachelors')$$,
  '22023', null, 'an already expired credential is refused');
select lives_ok($$select public.submit_professional_credential('nursing_degree', 'BSc Nursing (dummy)',
    p_issued_on => '2018-06-30', p_experience_years => 4::smallint,
    p_document_path => '33333333-3333-4333-8333-333333333333/bsn.pdf',
    p_institution => 'Dummy College of Nursing', p_qualification_level => 'bachelors',
    p_specialties => array['elderly-care', 'wound-care'],
    p_supporting_document_paths => array['33333333-3333-4333-8333-333333333333/transcript.pdf'])$$,
  'a nurse submits a qualification with specialties, experience and a supporting certificate');
select results_eq($$select status::text, submission_count from public.professional_credentials where credential_type = 'nursing_degree'$$,
  $$values ('pending', 1)$$, 'new submissions are always pending (never auto-approved)');

select throws_ok($$select public.submit_professional_credential('nursing_registration', 'PNMC registration (dummy)',
    p_issuing_body => 'PNMC', p_registration_number => '  ',
    p_document_path => '33333333-3333-4333-8333-333333333333/pnmc.pdf')$$,
  '22023', null, 'a registration needs the number as printed');
select lives_ok($$select public.submit_professional_credential('nursing_registration', 'PNMC registration (dummy)',
    p_issuing_body => 'PNMC', p_registration_number => 'DUMMY-RN-1', p_issued_on => '2018-09-01',
    p_document_path => '33333333-3333-4333-8333-333333333333/pnmc.pdf')$$,
  'a nurse submits a registration');
select is((select registration_number from public.professional_credentials where credential_type = 'nursing_registration'),
  'DUMMY-RN-1', 'the registration number is stored exactly as entered');
select throws_ok($$select public.submit_professional_credential('nursing_registration', 'Again',
    p_issuing_body => 'PNMC', p_registration_number => 'DUMMY-RN-2',
    p_document_path => '33333333-3333-4333-8333-333333333333/pnmc.pdf')$$,
  '55000', null, 'only one open registration at a time');
select throws_ok($$update public.professional_credentials set status = 'verified'$$,
  '42501', null, 'providers cannot approve their own credentials');
select is((select count(*)::int from public.credential_events where event = 'submitted'), 2,
  'each submission is recorded in the history');
select throws_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr, session_minutes)
                   values ('33333333-3333-4333-8333-333333333333', (select id from t_cat where slug = 'nursing'),
                           'Home nursing', 'per_session', 3000, 60)$$,
  'GS002', null, 'cannot publish nursing while credentials are pending');

set local role anon;
select is((select count(*)::int from public.get_provider_credentials('33333333-3333-4333-8333-333333333333')), 0,
  'the public sees no pending credentials');
select throws_ok($$select * from public.credential_events$$, '42501', null, 'anon cannot read credential history');

-- Admin review -----------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select throws_ok($$select public.admin_review_credential(
    (select id from public.professional_credentials where credential_type = 'nursing_registration'), 'verified')$$,
  '22023', null, 'verifying a registration requires recording how it was checked');
select lives_ok($$select public.admin_review_credential(
    (select id from public.professional_credentials where credential_type = 'nursing_registration'), 'verified',
    null, 'Checked on the council online register (dummy)')$$,
  'admin verifies the registration after checking the register');
select lives_ok($$select public.admin_review_credential(
    (select id from public.professional_credentials where credential_type = 'nursing_degree'), 'verified')$$,
  'admin verifies the qualification');
select is((select count(*)::int from public.credential_events where event = 'verified'), 2, 'approvals are in the history');
select is((select count(*)::int from public.admin_audit_logs where action = 'credential.review'), 2,
  'approvals are in the admin audit log');

-- Nurse can now publish; the public sees approved details only ------------------------
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select lives_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr, session_minutes)
                  values ('33333333-3333-4333-8333-333333333333', (select id from t_cat where slug = 'nursing'),
                          'Home nursing', 'per_session', 3000, 60)$$,
  'with qualification AND registration verified, nursing can be published');

set local role anon;
select results_eq(
  $$select credential_type::text, institution, specialties, experience_years::int
    from public.get_provider_credentials('33333333-3333-4333-8333-333333333333') where credential_type = 'nursing_degree'$$,
  $$values ('nursing_degree', 'Dummy College of Nursing', array['elderly-care', 'wound-care'], 4)$$,
  'the public sees the approved qualification');
select ok((select not (proargnames && array['registration_number', 'document_path', 'supporting_document_paths',
                                                'review_note', 'reviewed_by', 'reference_phone', 'reference_name'])
           from pg_proc where proname = 'get_provider_credentials'),
  'the public function never returns registration numbers, documents, notes, reviewers or reference contacts');
select is((select count(*)::int from public.provider_services s join t_cat c on c.id = s.category_id where c.slug = 'nursing'), 1,
  'the published nursing service is public');

-- Resubmission ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select lives_ok($$select public.admin_review_credential(
    (select id from public.professional_credentials where credential_type = 'nursing_degree'), 'resubmission_required',
    'Certificate scan is blurred (dummy)')$$,
  'admin can ask for resubmission of a verified credential');
set local role anon;
select is((select count(*)::int from public.provider_services s join t_cat c on c.id = s.category_id where c.slug = 'nursing'), 0,
  'the nursing service disappears as soon as the qualification is no longer verified');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select throws_ok($$select public.submit_professional_credential('nursing_registration', 'Wrong type',
    p_issuing_body => 'PNMC', p_registration_number => 'DUMMY-RN-9',
    p_document_path => '33333333-3333-4333-8333-333333333333/bsn-clear.pdf',
    p_credential_id => (select id from public.professional_credentials where credential_type = 'nursing_degree'))$$,
  '22023', null, 'the type cannot change on resubmission');
select lives_ok($$select public.submit_professional_credential('nursing_degree', 'BSc Nursing (dummy)',
    p_issued_on => '2018-06-30', p_experience_years => 5::smallint,
    p_document_path => '33333333-3333-4333-8333-333333333333/bsn-clear.pdf',
    p_institution => 'Dummy College of Nursing', p_qualification_level => 'bachelors',
    p_specialties => array['elderly-care'],
    p_credential_id => (select id from public.professional_credentials where credential_type = 'nursing_degree'))$$,
  'the nurse resubmits the same credential');
select results_eq($$select status::text, submission_count, reviewed_by is null from public.professional_credentials where credential_type = 'nursing_degree'$$,
  $$values ('pending', 2, true)$$, 'resubmission goes back to pending and clears the review');
select is((select array_agg(event order by id) from public.credential_events
           where credential_id = (select id from public.professional_credentials where credential_type = 'nursing_degree')),
  array['submitted', 'verified', 'resubmission_required', 'resubmitted'], 'the full history is kept');
select throws_ok($$select public.submit_professional_credential('nursing_degree', 'Again',
    p_issued_on => '2018-06-30', p_document_path => '33333333-3333-4333-8333-333333333333/bsn-clear.pdf',
    p_institution => 'X College', p_qualification_level => 'bachelors',
    p_credential_id => (select id from public.professional_credentials where credential_type = 'nursing_degree'))$$,
  '55000', null, 'a pending credential cannot be resubmitted');
select ok(private.is_document_referenced('professional-documents', '33333333-3333-4333-8333-333333333333/bsn.pdf'),
  'documents from earlier submissions stay protected as review evidence');

-- Other users -----------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
select throws_ok($$select public.submit_professional_credential('physiotherapy_degree', 'Hijack',
    p_issued_on => '2019-01-01', p_document_path => '55555555-5555-4555-8555-555555555555/dpt.pdf',
    p_institution => 'Dummy Uni', p_qualification_level => 'doctorate',
    p_credential_id => (select '00000000-0000-4000-8000-000000000000'::uuid))$$,
  'P0002', null, 'cannot resubmit a credential that is not yours');
select is((select count(*)::int from public.credential_events), 0, 'providers cannot read other providers'' history');
select throws_ok($$select public.submit_professional_credential('physiotherapy_degree', 'DPT (dummy)',
    p_issued_on => '2019-08-31', p_document_path => '55555555-5555-4555-8555-555555555555/dpt.pdf',
    p_institution => 'Dummy University', p_qualification_level => 'doctorate', p_specialties => array['wound-care'])$$,
  '22023', null, 'a physiotherapist cannot claim a nursing specialty');
select lives_ok($$select public.submit_professional_credential('physiotherapy_degree', 'DPT (dummy)',
    p_issued_on => '2019-08-31', p_experience_years => 3::smallint,
    p_document_path => '55555555-5555-4555-8555-555555555555/dpt.pdf',
    p_institution => 'Dummy University', p_qualification_level => 'doctorate',
    p_specialties => array['neurological-rehab', 'sports-rehab'])$$,
  'a physiotherapist submits a qualification with rehabilitation specialties');

select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select lives_ok($$select public.admin_review_credential(
    (select id from public.professional_credentials where credential_type = 'physiotherapy_degree'), 'verified')$$,
  'admin verifies the physiotherapy qualification');
select set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
select lives_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr, session_minutes)
                  values ('55555555-5555-4555-8555-555555555555', (select id from t_cat where slug = 'physiotherapy'),
                          'Home physiotherapy', 'per_session', 4000, 45)$$,
  'a verified physiotherapy qualification allows publishing physiotherapy');

-- Self-review and auto-approval are impossible ----------------------------------------
select set_config('request.jwt.claims', '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}', true);
select public.submit_professional_credential('nursing_degree', 'BSN (dummy)',
    p_issued_on => '2018-01-01', p_document_path => '66666666-6666-4666-8666-666666666666/bsn.pdf',
    p_institution => 'Dummy College', p_qualification_level => 'bachelors');
select throws_ok($$select public.admin_review_credential(
    (select id from public.professional_credentials where provider_id = '66666666-6666-4666-8666-666666666666'), 'verified')$$,
  '42501', null, 'an admin cannot approve their own credential');

reset role;
select throws_ok($$insert into public.professional_credentials (provider_id, credential_type, title, institution,
    qualification_level, document_path, status)
  values ('55555555-5555-4555-8555-555555555555', 'physiotherapy_registration', 'Auto', null, null, 'x.pdf', 'verified')$$,
  '42501', null, 'a credential cannot be inserted as verified without an admin reviewer');
select throws_ok($$update public.professional_credentials set status = 'verified',
    reviewed_by = '11111111-1111-4111-8111-111111111111', reviewed_at = now()
  where provider_id = '66666666-6666-4666-8666-666666666666'$$,
  '42501', null, 'a non-admin can never be recorded as the approver');

-- Reference data ------------------------------------------------------------------------
set local role anon;
select is((select count(*)::int from public.healthcare_specialties), 17, 'specialties are public reference data');
select throws_ok($$insert into public.healthcare_specialties (slug, role, name) values ('x', 'nurse', 'X')$$,
  '42501', null, 'anon cannot add specialties');
reset role;

select * from finish();
rollback;
