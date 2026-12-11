-- pgTAP tests for migration 11: police verification workflow and free-text town.
-- All identities and documents are DUMMY test data.
begin;
create extension if not exists pgtap with schema extensions;
select plan(47);

-- Fixtures ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'cust@test.local',   '{"display_name":"Cust"}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'help@test.local',   '{"display_name":"Helper","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'nurse@test.local',  '{"display_name":"Nurse","signup_role":"nurse"}', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-8444-444444444444', 'root@test.local',   '{"display_name":"Root"}', 'authenticated', 'authenticated'),
  ('55555555-5555-4555-8555-555555555555', 'old@test.local',    '{"display_name":"Expired","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('66666666-6666-4666-8666-666666666666', 'adminhelp@test.local', '{"display_name":"AdminHelper","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('77777777-7777-4777-8777-777777777777', 'asked@test.local',  '{"display_name":"Asked","signup_role":"house_helper"}', 'authenticated', 'authenticated');
insert into public.user_roles (user_id, role) values
  ('44444444-4444-4444-8444-444444444444', 'admin'),
  ('66666666-6666-4666-8666-666666666666', 'admin');

insert into public.cities (slug, name) values ('test-city', 'Test City');
insert into public.areas (city_id, slug, name) select id, 'test-area', 'Test Area' from public.cities where slug = 'test-city';
create temp table t_city as select id from public.cities where slug = 'test-city';
grant select on t_city to authenticated;

create function pg_temp.make_public(p_uid uuid) returns void language sql as $$
  with a as (
    insert into public.addresses (user_id, address_line, area_id, is_primary)
    values (p_uid, 'House 1, Test Street', (select id from public.areas where slug = 'test-area'), true)
    returning id
  )
  insert into public.identity_verifications (user_id, full_legal_name, cnic_masked, cnic_front_path, cnic_back_path,
    photo_path, residential_address_id, consent_given_at, consent_version, status)
  select p_uid, 'Dummy Person', '00000-*******-0', p_uid || '/f.jpg', p_uid || '/b.jpg', p_uid || '/p.jpg', a.id, now(), 'test', 'verified'
  from a;
  update public.provider_profiles set is_listed = true where user_id = p_uid;
$$;
select pg_temp.make_public('22222222-2222-4222-8222-222222222222');
select pg_temp.make_public('33333333-3333-4333-8333-333333333333');
select pg_temp.make_public('55555555-5555-4555-8555-555555555555');
select pg_temp.make_public('11111111-1111-4111-8111-111111111111');

insert into storage.objects (bucket_id, name, owner_id) values
  ('police-documents', '22222222-2222-4222-8222-222222222222/cert.pdf', '22222222-2222-4222-8222-222222222222'),
  ('police-documents', '33333333-3333-4333-8333-333333333333/cert.pdf', '33333333-3333-4333-8333-333333333333'),
  ('police-documents', '33333333-3333-4333-8333-333333333333/cert2.pdf', '33333333-3333-4333-8333-333333333333'),
  ('police-documents', '66666666-6666-4666-8666-666666666666/cert.pdf', '66666666-6666-4666-8666-666666666666');

-- An expired, previously completed record (written directly, as history).
insert into public.police_verifications (provider_id, status, authority, district, reference_number, verified_on,
  expires_on, document_path, submitted_at, submission_count, reviewed_by, reviewed_at, confirmation_method)
values ('55555555-5555-4555-8555-555555555555', 'completed', 'PKM (dummy)', 'Lahore', 'OLD-1', current_date - 400,
  current_date - 1, '55555555-5555-4555-8555-555555555555/old.pdf', now() - interval '400 days', 1,
  '44444444-4444-4444-8444-444444444444', now() - interval '399 days', 'Checked with authority (dummy)');

-- House helper walks through the workflow ------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);

select is((select count(*)::int from public.police_verifications), 0, 'no police record before starting');
select is(public.request_police_verification(), 'requested'::public.police_verification_status, 'a provider can start: requested');
select throws_ok($$select public.request_police_verification()$$, '55000', null, 'cannot start twice');
select throws_ok($$select public.mark_police_application_filed('PKM Lahore', 'Lahore', 'APP-123', current_date + 2)$$,
  '22023', null, 'application date cannot be in the future');
select is(public.mark_police_application_filed('PKM Lahore', 'Lahore', 'APP-123', current_date - 10),
  'pending'::public.police_verification_status, 'after applying to the police: pending');
select throws_ok($$select public.submit_police_evidence('PKM Lahore', 'Lahore', 'CC-1', current_date - 5, current_date - 6,
    '22222222-2222-4222-8222-222222222222/cert.pdf')$$, '22023', null, 'expiry must be after the verification date');
select throws_ok($$select public.submit_police_evidence('PKM Lahore', 'Lahore', 'CC-1', current_date + 2, null,
    '22222222-2222-4222-8222-222222222222/cert.pdf')$$, '22023', null, 'verification date cannot be in the future');
select throws_ok($$select public.submit_police_evidence('PKM Lahore', 'Lahore', 'CC-1', current_date - 5, null,
    '33333333-3333-4333-8333-333333333333/cert.pdf')$$, '42501', null, 'cannot use another provider''s document');
select is(public.submit_police_evidence('PKM Lahore', 'Lahore', 'CC-1', current_date - 5, current_date + 365,
    '22222222-2222-4222-8222-222222222222/cert.pdf'), 'submitted'::public.police_verification_status,
  'uploading the certificate: submitted');
select throws_ok($$update public.police_verifications set status = 'completed'$$, '42501', null,
  'providers cannot mark themselves completed');
select throws_ok($$insert into public.police_verifications (provider_id, status) values
    ('22222222-2222-4222-8222-222222222222', 'requested')$$, '42501', null, 'providers cannot write the table directly');
select is((select application_reference from public.police_verifications), 'APP-123',
  'provider can read their own record, including the application reference');

-- Customer ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select is((select count(*)::int from public.police_verifications), 0, 'customers cannot read police records');
select is((select count(*)::int from storage.objects where bucket_id = 'police-documents'), 0,
  'customers cannot read police evidence documents');
select throws_ok($$select public.request_police_verification()$$, '42501', null, 'customers cannot be police verified');
select throws_ok($$select public.admin_review_police_verification('22222222-2222-4222-8222-222222222222', 'completed',
    'I say so, trust me please')$$, '42501', null, 'customers cannot complete police verification');
select throws_ok($$select public.admin_request_police_verification('77777777-7777-4777-8777-777777777777')$$,
  '42501', null, 'non-admins cannot request police verification for others');

-- Badges while under review ---------------------------------------------------------
reset role;
set local role anon;
select is((select police_verified from public.get_provider_badges('22222222-2222-4222-8222-222222222222')), false,
  'submitted is not verified');
select throws_ok($$select * from public.police_verifications$$, '42501', null, 'anon cannot read police records');
reset role;

-- Admin review -------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select throws_ok($$select public.admin_review_police_verification('22222222-2222-4222-8222-222222222222', 'completed')$$,
  '22023', null, 'completion needs a recorded confirmation with the authority');
select throws_ok($$select public.admin_review_police_verification('22222222-2222-4222-8222-222222222222', 'completed', 'ok')$$,
  '22023', null, 'a one-word confirmation is not enough');
select throws_ok($$select public.admin_review_police_verification('22222222-2222-4222-8222-222222222222', 'rejected')$$,
  '22023', null, 'rejection needs a reason');
select throws_ok($$select public.admin_review_police_verification('22222222-2222-4222-8222-222222222222', 'rejected',
    null, 'other', null)$$, '22023', null, 'an "other" rejection needs an explanation');
select throws_ok($$select public.admin_review_police_verification('22222222-2222-4222-8222-222222222222', 'pending')$$,
  '22023', null, 'admins only decide completed or rejected');
select lives_ok($$select public.admin_review_police_verification('22222222-2222-4222-8222-222222222222', 'completed',
    'Reference CC-1 confirmed on the issuing authority''s verification portal (dummy)')$$,
  'admin completes after confirming with the authority');
select ok((select status = 'completed' and reviewed_by = '44444444-4444-4444-8444-444444444444' and reviewed_at is not null
           from public.police_verifications where provider_id = '22222222-2222-4222-8222-222222222222'),
  'completion records who reviewed and when');
select is((select count(*)::int from public.admin_audit_logs where action = 'police.review'
           and target_id = '22222222-2222-4222-8222-222222222222'), 1, 'the decision is audited');
select throws_ok($$select public.admin_review_police_verification('22222222-2222-4222-8222-222222222222', 'completed',
    'Confirmed again with the authority (dummy)')$$, '55000', null, 'cannot complete twice');

reset role;
set local role anon;
select is((select police_verified from public.get_provider_badges('22222222-2222-4222-8222-222222222222')), true,
  'customers see the completed status as a badge');
select is((select police_verified from public.get_provider_badges('55555555-5555-4555-8555-555555555555')), false,
  'an expired completion is not shown as verified');
reset role;

-- Rejection is never exposed, and the provider can try again --------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select is(public.submit_police_evidence('PKM Lahore', 'Lahore', 'CC-N', current_date - 3, null,
    '33333333-3333-4333-8333-333333333333/cert.pdf'), 'submitted'::public.police_verification_status,
  'a nurse can submit police evidence directly');
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select lives_ok($$select public.admin_review_police_verification('33333333-3333-4333-8333-333333333333', 'rejected',
    null, 'details_mismatch', 'Name on the certificate does not match the account')$$, 'admin can reject with a reason');
reset role;
set local role anon;
select is((select police_verified from public.get_provider_badges('33333333-3333-4333-8333-333333333333')), false,
  'a rejected provider simply shows as not police verified');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select is(public.submit_police_evidence('PKM Lahore', 'Lahore', 'CC-N2', current_date - 1, null,
    '33333333-3333-4333-8333-333333333333/cert2.pdf'), 'submitted'::public.police_verification_status,
  'after rejection the provider can submit new evidence');

-- An expired provider can start again
select set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
select is(public.request_police_verification(), 'requested'::public.police_verification_status,
  'an expired verification can be started again');

-- Revocation and self-review --------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select lives_ok($$select public.admin_review_police_verification('22222222-2222-4222-8222-222222222222', 'rejected',
    null, 'not_authentic', null)$$, 'admin can revoke a completed verification');
reset role;
set local role anon;
select is((select police_verified from public.get_provider_badges('22222222-2222-4222-8222-222222222222')), false,
  'a revoked verification disappears from the badge');
reset role;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}', true);
select is(public.submit_police_evidence('PKM Lahore', 'Lahore', 'CC-A', current_date - 1, null,
    '66666666-6666-4666-8666-666666666666/cert.pdf'), 'submitted'::public.police_verification_status,
  'an admin who is also a provider can submit');
select throws_ok($$select public.admin_review_police_verification('66666666-6666-4666-8666-666666666666', 'completed',
    'Confirmed with the authority myself (dummy)')$$, '42501', null, 'admins cannot complete their own verification');

-- Admin request --------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select throws_ok($$select public.admin_request_police_verification('11111111-1111-4111-8111-111111111111')$$,
  '22023', null, 'customers cannot be asked for police verification');
select lives_ok($$select public.admin_request_police_verification('77777777-7777-4777-8777-777777777777',
    'Recommended for cooking and cleaning jobs')$$, 'admin can ask a provider to get police verification');
select ok((select status = 'requested' and requested_by = '44444444-4444-4444-8444-444444444444'
           from public.police_verifications where provider_id = '77777777-7777-4777-8777-777777777777'),
  'the request records who asked');

-- Free-text town on addresses --------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select lives_ok($$insert into public.addresses (user_id, address_line, city_id, area_name)
    values ('11111111-1111-4111-8111-111111111111', 'Flat 3, Block B', (select id from t_city), '  Model   Town ')$$,
  'customers save an address with a typed town');
select is((select area_name from public.addresses where address_line = 'Flat 3, Block B'), 'Model Town',
  'the typed town is tidied');
select throws_ok($$insert into public.addresses (user_id, address_line, area_id, city_id, area_name)
    values ('11111111-1111-4111-8111-111111111111', 'Flat 4, Block B', 1, (select id from t_city), 'Gulberg')$$,
  '42501', null, 'clients can no longer write an area-list id');
select throws_ok($$update public.addresses set area_name = 'Somewhere Else'
    where id = (select residential_address_id from public.identity_verifications
                where user_id = '11111111-1111-4111-8111-111111111111')$$,
  '55000', null, 'the town of a verified identity address is locked');
reset role;

-- Categories ---------------------------------------------------------------------------
select ok((select bool_and(police_verification_recommended) from public.service_categories
           where 'house_helper' = any (allowed_roles))
          and not (select bool_or(police_verification_recommended) from public.service_categories
                   where not ('house_helper' = any (allowed_roles))),
  'police verification is recommended for domestic-work categories only');

select * from finish();
rollback;
