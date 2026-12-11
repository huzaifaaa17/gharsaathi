-- pgTAP tests for migration 15: permanent and live-in job posts, applications,
-- offers and agreements. All people and documents are DUMMY test data.
begin;
create extension if not exists pgtap with schema extensions;
select plan(52);

-- Fixtures ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'family@test.local',  '{"display_name":"Family"}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'help1@test.local',   '{"display_name":"Helper One","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'unver@test.local',   '{"display_name":"Unverified Family"}', 'authenticated', 'authenticated'),
  ('55555555-5555-4555-8555-555555555555', 'nurse@test.local',   '{"display_name":"Nurse","signup_role":"nurse"}', 'authenticated', 'authenticated'),
  ('77777777-7777-4777-8777-777777777777', 'help2@test.local',   '{"display_name":"Helper Two","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('88888888-8888-4888-8888-888888888888', 'help3@test.local',   '{"display_name":"Helper Unverified","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('99999999-9999-4999-8999-999999999999', 'other@test.local',   '{"display_name":"Other Family"}', 'authenticated', 'authenticated');

insert into public.cities (slug, name) values ('test-city', 'Test City');
create function pg_temp.make_verified(p_uid uuid) returns void language sql as $$
  with a as (
    insert into public.addresses (user_id, address_line, city_id, area_name, is_primary)
    values (p_uid, 'House 7, Private Street', (select id from public.cities where slug = 'test-city'), 'Gulberg III', true)
    returning id
  )
  insert into public.identity_verifications (user_id, full_legal_name, cnic_masked, cnic_front_path, cnic_back_path,
    photo_path, residential_address_id, consent_given_at, consent_version, status)
  select p_uid, 'Dummy Person', '00000-*******-0', p_uid || '/f.jpg', p_uid || '/b.jpg', p_uid || '/p.jpg', a.id, now(), 'test', 'verified'
  from a;
$$;
select pg_temp.make_verified('11111111-1111-4111-8111-111111111111');
select pg_temp.make_verified('22222222-2222-4222-8222-222222222222');
select pg_temp.make_verified('55555555-5555-4555-8555-555555555555');
select pg_temp.make_verified('77777777-7777-4777-8777-777777777777');
select pg_temp.make_verified('99999999-9999-4999-8999-999999999999');
update public.provider_profiles set is_listed = true where user_id = '22222222-2222-4222-8222-222222222222';
insert into public.availability (provider_id, weekday, start_time, end_time)
  select '22222222-2222-4222-8222-222222222222', d, '08:00', '20:00' from generate_series(0, 6) d;
insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr)
  values ('22222222-2222-4222-8222-222222222222', (select id from public.service_categories where slug = 'cooking'), 'Cooking', 'hourly', 1000);

create temp table t as
select
  (select id from public.cities where slug = 'test-city') as city,
  (select id from public.service_categories where slug = 'cooking') as cat_cooking,
  (select id from public.service_categories where slug = 'cleaning') as cat_cleaning,
  (select id from public.service_categories where slug = 'nursing') as cat_nursing,
  (select id from public.provider_services where title = 'Cooking') as svc_hourly,
  (select id from public.addresses where user_id = '11111111-1111-4111-8111-111111111111') as addr_family,
  (select id from public.addresses where user_id = '99999999-9999-4999-8999-999999999999') as addr_other,
  (now() at time zone 'Asia/Karachi')::date + 14 as start_day,
  (((now() at time zone 'Asia/Karachi')::date + 17 + time '10:00') at time zone 'Asia/Karachi') as during_job;
grant select on t to anon, authenticated;

-- One helper call with the usual live-in terms; arguments vary per test.
create function pg_temp.post(p_cats smallint[], p_type public.engagement_type, p_accommodation boolean, p_holiday smallint,
                             p_title text default 'Live-in cook and cleaner', p_id uuid default null)
returns uuid language sql as $$
  select public.save_job_post(p_id, p_title, p_cats, p_type, 40000, (select city from t), '  Gulberg   III ',
    array[1,2,3,4,5,6]::smallint[], p_holiday, null, null, p_accommodation, 'Private room with attached bath (dummy)',
    true, 'Three meals a day', (select start_day from t), 12::smallint,
    'Cooking three meals a day and cleaning the house (dummy duties).');
$$;
grant execute on function pg_temp.post(smallint[], public.engagement_type, boolean, smallint, text, uuid) to authenticated;

-- Posting -----------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select throws_ok($$select pg_temp.post(array[(select cat_cooking from t)]::smallint[], 'live_in', true, 0::smallint)$$,
  'GS001', null, 'a customer must be identity-verified to post a job');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$select pg_temp.post(array[(select cat_nursing from t)]::smallint[], 'live_in', true, 0::smallint)$$,
  '22023', null, 'job posts are for household services only (no healthcare)');
select throws_ok($$select pg_temp.post(array[(select cat_cooking from t)]::smallint[], 'live_in', false, 0::smallint)$$,
  '23514', null, 'a live-in job must provide accommodation');
select throws_ok($$select pg_temp.post(array[(select cat_cooking from t)]::smallint[], 'live_in', true, 1::smallint)$$,
  '23514', null, 'the weekly holiday cannot be a working day');
select lives_ok($$select pg_temp.post(array[(select cat_cooking from t), (select cat_cleaning from t)]::smallint[], 'live_in', true, 0::smallint)$$,
  'a verified family posts a live-in job');
select is((select area_name from public.job_posts), 'Gulberg III', 'the town is stored tidily (general location only)');

-- Privacy of posts -------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is((select count(*)::int from public.job_posts), 0, 'workers cannot read job posts directly');
select throws_ok($$insert into public.job_posts (customer_id, title, category_ids, engagement_type, monthly_salary_pkr, city_id,
                     area_name, working_days, accommodation_provided, start_date, responsibilities)
                   select '22222222-2222-4222-8222-222222222222', 'Fake post', array[cat_cooking]::smallint[], 'live_in', 5000, city,
                     'Town', array[1]::smallint[], true, start_day, 'Twenty characters at least here' from t$$,
  '42501', null, 'job posts cannot be written directly');
select results_eq($$select title, city_name, area_name, monthly_salary_pkr, weekly_holiday::int, total_count::int
                    from public.list_open_jobs()$$,
  $$values ('Live-in cook and cleaner'::text, 'Test City'::text, 'Gulberg III'::text, 40000, 0, 1)$$,
  'a house helper browses jobs: terms, city and town only');
select is((select count(*)::int from information_schema.parameters
           where specific_schema = 'public' and specific_name like 'list\_open\_jobs\_%'
             and parameter_name in ('customer_id', 'address_line', 'address_id', 'phone', 'email')), 0,
  'the job listing exposes no employer identity or address columns');
select set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
select throws_ok($$select * from public.list_open_jobs()$$, '42501', null, 'only house helpers browse domestic job listings');
set local role anon;
select throws_ok($$select * from public.list_open_jobs()$$, '42501', null, 'anonymous visitors cannot browse jobs');
set local role authenticated;

-- Applying ------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"88888888-8888-4888-8888-888888888888","role":"authenticated"}', true);
select throws_ok($$select public.apply_to_job((select id from public.list_open_jobs()))$$,
  'GS001', null, 'an unverified worker cannot apply');
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select lives_ok($$select public.apply_to_job((select id from public.list_open_jobs()), 'I have 6 years of experience (dummy)', 42000)$$,
  'a verified helper applies');
select throws_ok($$select public.apply_to_job((select id from public.list_open_jobs()))$$,
  '23505', null, 'a helper cannot apply twice');
select lives_ok($$select public.withdraw_job_application((select id from public.job_applications))$$, 'the helper withdraws');
select lives_ok($$select public.apply_to_job((select id from public.list_open_jobs()), 'Applying again (dummy)')$$,
  'and can apply again after withdrawing');
select is((select my_application_status::text from public.list_open_jobs()), 'applied', 'the listing shows the helper''s own status');
select set_config('request.jwt.claims', '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}', true);
select lives_ok($$select public.apply_to_job((select id from public.list_open_jobs()))$$, 'a second helper applies');
select is((select count(*)::int from public.job_applications), 1, 'a worker sees only their own application');
select throws_ok($$select * from public.list_job_applicants((select job_id from public.job_applications))$$,
  '42501', null, 'workers cannot list other applicants');

-- Employer reviews applicants --------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select results_eq($$select display_name, identity_verified from public.list_job_applicants((select id from public.job_posts)) order by display_name$$,
  $$values ('Helper One'::text, true), ('Helper Two'::text, true)$$,
  'the family sees applicants with safe profile fields and verification status');
select lives_ok($$select public.set_job_application_status(
                    (select id from public.job_applications where worker_id = '77777777-7777-4777-8777-777777777777'), 'shortlisted')$$,
  'the family shortlists helper two');
select throws_ok($$select public.set_job_application_status(
                     (select id from public.job_applications where worker_id = '77777777-7777-4777-8777-777777777777'), 'hired')$$,
  '55000', null, 'hiring happens only through an accepted offer');
select lives_ok($$select public.make_job_offer((select id from public.job_applications where worker_id = '22222222-2222-4222-8222-222222222222'),
                                              (select addr_family from t), 41000, null, 'Welcome (dummy)')$$,
  'the family offers the job to helper one at an agreed salary');
select results_eq($$select a.status::text, b.status::text, b.engagement_type::text, b.total_price_pkr,
                           b.response_due_at between now() + interval '6 days 23 hours' and now() + interval '7 days 1 hour',
                           e.weekly_holiday::int, e.accommodation_provided, e.room_details, e.food_details,
                           e.end_date = (select (start_day + interval '12 months')::date - 1 from t)
                    from public.job_applications a
                    join public.bookings b on b.id = a.booking_id
                    join public.employment_details e on e.booking_id = b.id
                    where a.worker_id = '22222222-2222-4222-8222-222222222222'$$,
  $$values ('offered'::text, 'pending'::text, 'live_in'::text, 41000, true, 0, true,
            'Private room with attached bath (dummy)'::text, 'Three meals a day'::text, true)$$,
  'the offer is a pending live-in agreement carrying all the posted terms, open for 7 days');
select throws_ok($$select pg_temp.post(array[(select cat_cooking from t)]::smallint[], 'live_in', true, 0::smallint,
                                      'Changed title', (select id from public.job_posts))$$,
  '55000', null, 'terms cannot be edited after an offer');
select lives_ok($$select public.make_job_offer((select id from public.job_applications where worker_id = '77777777-7777-4777-8777-777777777777'),
                                              (select addr_family from t))$$,
  'the family also offers to helper two');

select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select throws_ok($$select public.withdraw_job_application((select id from public.job_applications))$$,
  '55000', null, 'with an offer pending, the helper answers the offer instead of withdrawing');
select is((select count(*)::int from public.addresses where user_id = '11111111-1111-4111-8111-111111111111'), 0,
  'the family''s address stays hidden while the offer is pending');
select is(public.respond_to_booking((select booking_id from public.job_applications), true, 'Happy to join'),
  'confirmed'::public.booking_status, 'helper one accepts the offer');

select results_eq($$select (select status::text from public.job_applications), (select count(*)::int from public.addresses
                     where user_id = '11111111-1111-4111-8111-111111111111')$$,
  $$values ('hired'::text, 1)$$, 'the helper is hired and now sees the work address');
select is((select status from public.list_my_job_applications()), 'hired'::public.job_application_status,
  'the helper''s applications page shows the hire');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select is((select status::text from public.job_posts), 'filled', 'the post is marked filled');
select results_eq($$select a.status::text, b.status::text, b.cancellation_reason
                    from public.job_applications a join public.bookings b on b.id = a.booking_id
                    where a.worker_id = '77777777-7777-4777-8777-777777777777'$$,
  $$values ('not_selected'::text, 'cancelled'::text, 'The position has been filled.'::text)$$,
  'the other open offer is withdrawn automatically');

select set_config('request.jwt.claims', '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}', true);
select throws_ok($$select public.respond_to_booking((select booking_id from public.job_applications), true)$$,
  '55000', null, 'a withdrawn offer cannot be accepted');
select is((select status::text from public.list_my_job_applications()), 'not_selected',
  'helper two sees that they were not selected');
select is((select count(*)::int from public.addresses where user_id = '11111111-1111-4111-8111-111111111111'), 0,
  'helper two never sees the family''s address');

-- The agreement blocks other bookings --------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"99999999-9999-4999-8999-999999999999","role":"authenticated"}', true);
select throws_ok($$select public.create_booking((select svc_hourly from t), (select during_job from t), 2, (select addr_other from t))$$,
  'GS004', null, 'an active live-in agreement blocks another family''s hourly booking');
select is((select count(*)::int from public.bookings), 0, 'other families cannot see the agreement');
select is((select count(*)::int from public.employment_details), 0, 'other families cannot see the agreed terms');

-- Both parties see the terms and can report disputes ----------------------------------------
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select results_eq($$select monthly_salary_pkr, weekly_holiday::int, room_details from public.employment_details$$,
  $$values (41000, 0, 'Private room with attached bath (dummy)'::text)$$, 'the worker sees the agreed terms');
select lives_ok($$insert into public.reports (reporter_id, reported_user_id, booking_id, reason, details)
                  select '22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111', booking_id,
                         'employment_terms', 'Salary for last month was not paid in full (dummy).'
                  from public.job_applications$$,
  'the worker can report a dispute about the agreed terms');
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select results_eq($$select e.monthly_salary_pkr, e.food_details from public.employment_details e
                    join public.bookings b on b.id = e.booking_id where b.status = 'confirmed'$$,
  $$values (41000, 'Three meals a day'::text)$$, 'the family sees the same agreed terms');
select is((select count(*)::int from public.reports), 0, 'the family cannot read the worker''s report');
select lives_ok($$insert into public.reports (reporter_id, reported_user_id, booking_id, reason, details)
                  select '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', id,
                         'employment_terms', 'Worker left without the agreed notice (dummy).'
                  from public.bookings where engagement_type = 'live_in' and status = 'confirmed'$$,
  'the family can report a dispute too');
reset role;
create temp table t_agreement as select id from public.bookings where engagement_type = 'live_in' and status = 'confirmed';
grant select on t_agreement to authenticated;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"99999999-9999-4999-8999-999999999999","role":"authenticated"}', true);
select throws_ok($$insert into public.reports (reporter_id, booking_id, reason, details)
                   select '99999999-9999-4999-8999-999999999999', id, 'employment_terms', 'Not my agreement at all' from t_agreement$$,
  '42501', null, 'outsiders cannot file a report on someone else''s agreement');

-- Closing posts and the open-post cap ---------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select lives_ok($$select pg_temp.post(array[(select cat_cleaning from t)]::smallint[], 'live_in', true, 0::smallint, 'Second live-in job')$$,
  'the family posts another job');
select lives_ok($$select public.close_job_post((select id from public.job_posts where title = 'Second live-in job'))$$,
  'and closes it');
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is((select count(*)::int from public.list_open_jobs()), 0, 'filled and closed posts are not listed');
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select lives_ok($$select pg_temp.post(array[(select cat_cooking from t)]::smallint[], 'live_in', true, 0::smallint, 'Open job number ' || i)
                  from generate_series(1, 5) i$$,
  'a family can have five open posts');
select throws_ok($$select pg_temp.post(array[(select cat_cooking from t)]::smallint[], 'live_in', true, 0::smallint, 'One job too many')$$,
  '55000', null, 'but not a sixth');

select * from finish();
rollback;
