-- pgTAP tests for migration 16: public marketplace search.
-- All people, registration numbers and documents are DUMMY test data.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

-- Fixtures ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'cust@test.local',   '{"display_name":"Customer"}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'a@test.local',      '{"display_name":"A Helper","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('77777777-7777-4777-8777-777777777777', 'b@test.local',      '{"display_name":"B Helper","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('88888888-8888-4888-8888-888888888888', 'c@test.local',      '{"display_name":"C Unverified","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('55555555-5555-4555-8555-555555555555', 'd@test.local',      '{"display_name":"D Nurse Unregistered","signup_role":"nurse"}', 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'e@test.local',      '{"display_name":"E Nurse","signup_role":"nurse"}', 'authenticated', 'authenticated'),
  ('66666666-6666-4666-8666-666666666666', 'f@test.local',      '{"display_name":"F Physio","signup_role":"physiotherapist"}', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-8444-444444444444', 'root@test.local',   '{"display_name":"Root"}', 'authenticated', 'authenticated');
insert into public.user_roles (user_id, role) values ('44444444-4444-4444-8444-444444444444', 'admin');

insert into public.cities (slug, name) values ('test-city', 'Test City'), ('other-city', 'Other City');
create function pg_temp.make_verified(p_uid uuid, p_city text) returns void language sql as $$
  with a as (
    insert into public.addresses (user_id, address_line, city_id, area_name, is_primary)
    values (p_uid, 'House 9, Secret Street', (select id from public.cities where slug = p_city), 'Secret Block', true)
    returning id
  )
  insert into public.identity_verifications (user_id, full_legal_name, cnic_masked, cnic_front_path, cnic_back_path,
    photo_path, residential_address_id, consent_given_at, consent_version, status)
  select p_uid, 'Dummy Person', '00000-*******-0', p_uid || '/f.jpg', p_uid || '/b.jpg', p_uid || '/p.jpg', a.id, now(), 'test', 'verified'
  from a;
$$;
select pg_temp.make_verified('11111111-1111-4111-8111-111111111111', 'test-city');
select pg_temp.make_verified('22222222-2222-4222-8222-222222222222', 'test-city');
select pg_temp.make_verified('77777777-7777-4777-8777-777777777777', 'other-city');
select pg_temp.make_verified('55555555-5555-4555-8555-555555555555', 'test-city');
select pg_temp.make_verified('33333333-3333-4333-8333-333333333333', 'test-city');
select pg_temp.make_verified('66666666-6666-4666-8666-666666666666', 'test-city');

update public.profiles set city_id = (select id from public.cities where slug = 'test-city'), area_name = ' Gulberg  III '
  where id = '22222222-2222-4222-8222-222222222222';
update public.profiles set city_id = (select id from public.cities where slug = 'other-city'), area_name = 'Saddar'
  where id = '77777777-7777-4777-8777-777777777777';
update public.profiles set city_id = (select id from public.cities where slug = 'test-city'), area_name = 'Model Town'
  where id in ('88888888-8888-4888-8888-888888888888', '55555555-5555-4555-8555-555555555555',
               '33333333-3333-4333-8333-333333333333', '66666666-6666-4666-8666-666666666666');
update public.provider_profiles set is_listed = true where user_id <> '88888888-8888-4888-8888-888888888888';
update public.provider_profiles set years_experience = 5, accepts_live_in = true, rating_avg = 4.5, rating_count = 2
  where user_id = '22222222-2222-4222-8222-222222222222';
update public.provider_profiles set years_experience = 1 where user_id = '77777777-7777-4777-8777-777777777777';
update public.provider_profiles set years_experience = 8 where user_id = '33333333-3333-4333-8333-333333333333';
update public.provider_profiles set years_experience = 2 where user_id = '66666666-6666-4666-8666-666666666666';

-- Credentials: E has both nursing credentials (elderly-care specialty), D only a degree, F a physio degree.
insert into public.professional_credentials (provider_id, credential_type, title, institution, qualification_level, issued_on,
                                             specialties, document_path, status, reviewed_by, reviewed_at)
values
  ('33333333-3333-4333-8333-333333333333', 'nursing_degree', 'BSc Nursing (dummy)', 'Dummy College', 'bachelors', '2015-01-01',
   array['elderly-care'], '33333333-3333-4333-8333-333333333333/bsn.pdf', 'verified', '44444444-4444-4444-8444-444444444444', now()),
  ('55555555-5555-4555-8555-555555555555', 'nursing_degree', 'Diploma (dummy)', 'Dummy School', 'diploma', '2016-01-01',
   '{}', '55555555-5555-4555-8555-555555555555/dip.pdf', 'verified', '44444444-4444-4444-8444-444444444444', now()),
  ('66666666-6666-4666-8666-666666666666', 'physiotherapy_degree', 'DPT (dummy)', 'Dummy University', 'doctorate', '2019-01-01',
   '{}', '66666666-6666-4666-8666-666666666666/dpt.pdf', 'verified', '44444444-4444-4444-8444-444444444444', now());
insert into public.professional_credentials (provider_id, credential_type, title, issuing_body, registration_number, document_path,
                                             status, reviewed_by, reviewed_at, verification_method)
values ('33333333-3333-4333-8333-333333333333', 'nursing_registration', 'Registration (dummy)', 'Dummy Council', 'DUMMY-0001',
        '33333333-3333-4333-8333-333333333333/reg.pdf', 'verified', '44444444-4444-4444-8444-444444444444', now(), 'Checked (dummy)');

insert into public.police_verifications (provider_id, status, authority, district, reference_number, verified_on,
  expires_on, document_path, submitted_at, submission_count, reviewed_by, reviewed_at, confirmation_method)
values ('22222222-2222-4222-8222-222222222222', 'completed', 'Dummy authority', 'Lahore', 'DUMMY-REF', current_date - 10,
  current_date + 300, '22222222-2222-4222-8222-222222222222/cert.pdf', now() - interval '10 days', 1,
  '44444444-4444-4444-8444-444444444444', now() - interval '9 days', 'Checked with authority (dummy)');

insert into public.availability (provider_id, weekday, start_time, end_time)
  select p, d, '08:00', '20:00'
  from generate_series(0, 6) d,
       unnest(array['22222222-2222-4222-8222-222222222222', '88888888-8888-4888-8888-888888888888',
                     '33333333-3333-4333-8333-333333333333', '66666666-6666-4666-8666-666666666666']::uuid[]) p;

insert into public.provider_services (provider_id, category_id, title, engagement_type, pricing_unit, price_pkr, session_minutes) values
  ('22222222-2222-4222-8222-222222222222', 1, 'Home cooking', 'one_time', 'hourly', 800, null),
  ('22222222-2222-4222-8222-222222222222', 2, 'Permanent cleaning', 'permanent', 'monthly', 30000, null),
  ('77777777-7777-4777-8777-777777777777', 1, 'Cooking', 'one_time', 'hourly', 1500, null),
  ('77777777-7777-4777-8777-777777777777', 4, 'Elderly companion', 'one_time', 'hourly', 1200, null),
  ('33333333-3333-4333-8333-333333333333', 5, 'Home nursing visit', 'one_time', 'per_session', 2500, 60),
  ('66666666-6666-4666-8666-666666666666', 6, 'Physio session', 'one_time', 'per_session', 3000, 45);

create temp table t as
select (select id from public.cities where slug = 'test-city') as city,
       ((now() at time zone 'Asia/Karachi')::date + 7 + time '10:00') at time zone 'Asia/Karachi' as d7_10,
       ((now() at time zone 'Asia/Karachi')::date + 7 + time '21:00') at time zone 'Asia/Karachi' as d7_21;
grant select on t to anon, authenticated;

-- A confirmed visit for A at d7 10:00-12:00.
insert into public.bookings (customer_id, provider_id, service_id, category_id, engagement_type, pricing_unit, unit_price_pkr,
                             quantity, total_price_pkr, starts_at, ends_at, address_id, city_id, area_name, status)
select '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222',
       (select id from public.provider_services where title = 'Home cooking'), 1, 'one_time', 'hourly', 800, 2, 1600,
       d7_10, d7_10 + interval '2 hours', (select id from public.addresses where user_id = '11111111-1111-4111-8111-111111111111'),
       city, 'Secret Block', 'confirmed'
from t;

-- Tests (as an anonymous visitor) ------------------------------------------------------
set local role anon;

select results_eq($$select display_name from public.search_providers() order by display_name$$,
  $$values ('A Helper'::text), ('B Helper'::text), ('E Nurse'::text), ('F Physio'::text)$$,
  'anyone can search; only listed, identity-verified providers with a bookable service appear');
select is((select count(*)::int from public.search_providers() where display_name like 'C %'), 0,
  'a provider without verified identity is never listed');
select is((select count(*)::int from public.search_providers(p_section => 'nurse') where display_name like 'D %'), 0,
  'a nurse without a verified registration cannot appear as a nurse');
select results_eq($$select display_name from public.search_providers(p_section => 'house_helper') order by display_name$$,
  $$values ('A Helper'::text), ('B Helper'::text)$$, 'House Helpers section');
select results_eq($$select display_name, qualified from public.search_providers(p_section => 'nurse')$$,
  $$values ('E Nurse'::text, true)$$, 'Nurses section shows only qualified, registered nurses');
select results_eq($$select display_name from public.search_providers(p_section => 'physiotherapist')$$,
  $$values ('F Physio'::text)$$, 'Physiotherapists section');
select results_eq($$select display_name from public.search_providers(p_section => 'elderly_care') order by display_name$$,
  $$values ('B Helper'::text), ('E Nurse'::text)$$,
  'Elderly Care section: elderly assistance services and nurses with an approved elderly-care specialty');
select results_eq($$select display_name from public.search_providers(p_city_id => (select city from t), p_section => 'house_helper')$$,
  $$values ('A Helper'::text)$$, 'filter by city');
select results_eq($$select display_name, area_name from public.search_providers(p_area => 'gulberg')$$,
  $$values ('A Helper'::text, 'Gulberg III'::text)$$, 'filter by town (case-insensitive); the town is the only location shown');
select results_eq($$select display_name, min_price_pkr, min_price_unit::text
                    from public.search_providers(p_category_slug => 'cooking', p_pricing_unit => 'hourly', p_max_price => 1000)$$,
  $$values ('A Helper'::text, 800, 'hourly'::text)$$, 'filter by service, price unit and budget');
select results_eq($$select display_name, min_price_pkr from public.search_providers(p_pricing_unit => 'monthly')$$,
  $$values ('A Helper'::text, 30000)$$, 'monthly price filter');
select results_eq($$select display_name, min_price_pkr from public.search_providers(p_pricing_unit => 'per_session', p_min_price => 2800)$$,
  $$values ('F Physio'::text, 3000)$$, 'per-session price and minimum budget');
select results_eq($$select display_name from public.search_providers(p_section => 'house_helper', p_min_experience => 3::smallint)$$,
  $$values ('A Helper'::text)$$, 'filter by experience');
select results_eq($$select display_name from public.search_providers(p_qualified => true) order by display_name$$,
  $$values ('E Nurse'::text), ('F Physio'::text)$$, 'filter by approved professional qualification');
select results_eq($$select display_name, police_verified from public.search_providers(p_police_verified => true)$$,
  $$values ('A Helper'::text, true)$$, 'filter by completed police verification');
select results_eq($$select display_name from public.search_providers(p_min_rating => 4)$$,
  $$values ('A Helper'::text)$$, 'filter by rating (providers without reviews are excluded)');
select results_eq($$select display_name from public.search_providers(p_live_in => true)$$,
  $$values ('A Helper'::text)$$, 'filter by live-in availability');
select results_eq($$select display_name from public.search_providers(p_sort => 'price', p_section => 'house_helper')$$,
  $$values ('A Helper'::text), ('B Helper'::text)$$, 'sort by price');
select results_eq($$select display_name from public.search_providers(p_section => 'house_helper',
                     p_available_at => (select d7_10 from t) + interval '3 hours', p_duration_minutes => 60)$$,
  $$values ('A Helper'::text)$$, 'filter by date/time: only providers working and free then');
select is((select count(*)::int from public.search_providers(p_section => 'house_helper',
            p_available_at => (select d7_10 from t) + interval '1 hour', p_duration_minutes => 60)), 0,
  'a confirmed booking makes the provider unavailable at that time');
select is((select count(*)::int from public.search_providers(p_available_at => (select d7_21 from t))), 0,
  'nobody is available outside working hours');
select throws_ok($$select * from public.search_providers(p_section => 'plumbers')$$, '22023', null, 'unknown sections are refused');
select is((select count(*)::int from information_schema.parameters
           where specific_schema = 'public' and specific_name like 'search\_providers\_%' and parameter_mode = 'OUT'
             and (parameter_name like '%cnic%' or parameter_name like '%address%' or parameter_name like '%phone%'
                  or parameter_name like '%email%' or parameter_name like '%registration%' or parameter_name like '%document%')), 0,
  'search results never include CNIC, address, contact, registration or document fields');
select is((select count(*)::int from public.search_providers() where area_name = 'Secret Block'), 0,
  'the private home address town is never used as the public location');

select * from finish();
rollback;
