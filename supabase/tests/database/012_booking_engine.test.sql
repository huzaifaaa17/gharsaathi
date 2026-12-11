-- pgTAP tests for migration 14: booking and scheduling engine v2.
-- Category rules, packages, auto-rejection of overlapping pending requests,
-- follow-ups, rescheduling, expiry, live-in blocking, notice, request cap,
-- public availability. All people and documents are DUMMY test data.
begin;
create extension if not exists pgtap with schema extensions;
select plan(72);

-- Fixtures ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'cust1@test.local',  '{"display_name":"Cust One"}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'help@test.local',   '{"display_name":"Helper","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'cust2@test.local',  '{"display_name":"Cust Two"}', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-8444-444444444444', 'root@test.local',   '{"display_name":"Root"}', 'authenticated', 'authenticated'),
  ('55555555-5555-4555-8555-555555555555', 'physio@test.local', '{"display_name":"Physio","signup_role":"physiotherapist"}', 'authenticated', 'authenticated'),
  ('66666666-6666-4666-8666-666666666666', 'other@test.local',  '{"display_name":"Outsider"}', 'authenticated', 'authenticated');
insert into public.user_roles (user_id, role) values ('44444444-4444-4444-8444-444444444444', 'admin');

insert into public.cities (slug, name) values ('test-city', 'Test City');
create function pg_temp.make_verified(p_uid uuid) returns void language sql as $$
  with a as (
    insert into public.addresses (user_id, address_line, city_id, area_name, is_primary)
    values (p_uid, 'House 1, Test Street', (select id from public.cities where slug = 'test-city'), 'Test Town', true)
    returning id
  )
  insert into public.identity_verifications (user_id, full_legal_name, cnic_masked, cnic_front_path, cnic_back_path,
    photo_path, residential_address_id, consent_given_at, consent_version, status)
  select p_uid, 'Dummy Person', '00000-*******-0', p_uid || '/f.jpg', p_uid || '/b.jpg', p_uid || '/p.jpg', a.id, now(), 'test', 'verified'
  from a;
$$;
select pg_temp.make_verified('11111111-1111-4111-8111-111111111111');
select pg_temp.make_verified('22222222-2222-4222-8222-222222222222');
select pg_temp.make_verified('33333333-3333-4333-8333-333333333333');
select pg_temp.make_verified('55555555-5555-4555-8555-555555555555');
update public.provider_profiles set is_listed = true
  where user_id in ('22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555');

insert into public.professional_credentials (provider_id, credential_type, title, institution, qualification_level, issued_on,
                                             document_path, status, reviewed_by, reviewed_at)
values ('55555555-5555-4555-8555-555555555555', 'physiotherapy_degree', 'DPT (dummy)', 'Dummy University', 'doctorate',
        '2019-01-01', '55555555-5555-4555-8555-555555555555/dpt.pdf', 'verified', '44444444-4444-4444-8444-444444444444', now());

insert into public.availability (provider_id, weekday, start_time, end_time)
  select p, d, '08:00', '20:00'
  from generate_series(0, 6) d,
       unnest(array['22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555']::uuid[]) p;

insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr)
  values ('22222222-2222-4222-8222-222222222222', (select id from public.service_categories where slug = 'cooking'), 'Cooking', 'hourly', 1000);
insert into public.provider_services (provider_id, category_id, title, engagement_type, pricing_unit, price_pkr)
  values ('22222222-2222-4222-8222-222222222222', (select id from public.service_categories where slug = 'cleaning'), 'Live-in help', 'live_in', 'monthly', 45000);
insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr, session_minutes)
  values ('55555555-5555-4555-8555-555555555555', (select id from public.service_categories where slug = 'physiotherapy'), 'Home session', 'per_session', 3000, 60);

create function pg_temp.k(p_day integer, p_time time) returns timestamptz language sql stable as $$
  select ((now() at time zone 'Asia/Karachi')::date + p_day + p_time) at time zone 'Asia/Karachi';
$$;
create temp table t as
select
  (select id from public.service_categories where slug = 'physiotherapy') as cat_physio,
  (select id from public.service_categories where slug = 'cleaning') as cat_cleaning,
  (select id from public.provider_services where title = 'Cooking') as svc_hourly,
  (select id from public.provider_services where title = 'Live-in help') as svc_live_in,
  (select id from public.provider_services where title = 'Home session') as svc_session,
  (select id from public.addresses where user_id = '11111111-1111-4111-8111-111111111111') as addr_c1,
  (select id from public.addresses where user_id = '33333333-3333-4333-8333-333333333333') as addr_c2,
  pg_temp.k(7, '08:00') as d7_08, pg_temp.k(7, '10:00') as d7_10, pg_temp.k(7, '12:00') as d7_12,
  pg_temp.k(7, '13:00') as d7_13, pg_temp.k(7, '16:00') as d7_16, pg_temp.k(7, '16:30') as d7_1630,
  pg_temp.k(7, '21:00') as d7_21,
  pg_temp.k(8, '10:00') as d8_10, pg_temp.k(9, '10:00') as d9_10, pg_temp.k(10, '10:00') as d10_10,
  pg_temp.k(10, '10:30') as d10_1030, pg_temp.k(10, '14:00') as d10_14, pg_temp.k(11, '10:00') as d11_10,
  pg_temp.k(12, '10:00') as d12_10, pg_temp.k(14, '10:00') as d14_10,
  pg_temp.k(25, '10:00') as d25_10, pg_temp.k(45, '10:00') as d45_10, pg_temp.k(90, '10:00') as d90_10,
  (now() at time zone 'Asia/Karachi')::date + 20 as live_start,
  (now() at time zone 'Asia/Karachi')::date + 40 as last_day;
grant select on t to anon, authenticated;

-- Category rules ----------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
select throws_ok($$insert into public.provider_services (provider_id, category_id, title, engagement_type, pricing_unit, price_pkr)
                   select '55555555-5555-4555-8555-555555555555', cat_physio, 'Monthly physio', 'live_in', 'monthly', 60000 from t$$,
  '22023', null, 'physiotherapy has no monthly or live-in arrangements');
select throws_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr)
                   select '55555555-5555-4555-8555-555555555555', cat_physio, 'Hourly physio', 'hourly', 2000 from t$$,
  '22023', null, 'physiotherapy is priced per session, per visit or per package, not hourly');
select throws_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr, session_minutes)
                   select '55555555-5555-4555-8555-555555555555', cat_physio, 'Rehab package', 'package', 12000, 60 from t$$,
  '23514', null, 'a package must say how many sessions it contains');
select lives_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr, session_minutes, package_sessions)
                  select '55555555-5555-4555-8555-555555555555', cat_physio, 'Knee rehab package', 'package', 12000, 60, 5 from t$$,
  'a verified physiotherapist can offer a 5-session rehabilitation package');
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select throws_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr, session_minutes, package_sessions)
                   select '22222222-2222-4222-8222-222222222222', cat_cleaning, 'Cleaning bundle', 'package', 5000, 60, 4 from t$$,
  '22023', null, 'house-help categories cannot be sold as session packages');

-- Packages ------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$select public.create_booking((select id from public.provider_services where package_sessions = 5),
                                                (select d8_10 from t), 1, (select addr_c1 from t))$$,
  '22023', null, 'a package cannot be booked as a single appointment');
select throws_ok($$select public.create_package_booking((select id from public.provider_services where package_sessions = 5),
                     array[d8_10, d9_10, d10_10, d11_10], addr_c1) from t$$,
  '22023', null, 'a package needs exactly as many session times as it contains');
select throws_ok($$select public.create_package_booking((select id from public.provider_services where package_sessions = 5),
                     array[d8_10, d9_10, d10_10, d10_1030, d11_10], addr_c1) from t$$,
  '22023', null, 'package sessions cannot overlap each other');
select lives_ok($$select public.create_package_booking((select id from public.provider_services where package_sessions = 5),
                    array[d12_10, d8_10, d10_10, d9_10, d11_10], addr_c1, 'Knee rehab after surgery (dummy)') from t$$,
  'customer requests a 5-session package (times in any order)');
select results_eq($$select count(*)::int, sum(total_price_pkr)::int, bool_and(status = 'pending'), bool_and(pricing_unit = 'package'),
                           count(distinct response_due_at)::int
                    from public.bookings where package_id is not null$$,
  $$values (5, 12000, true, true, 1)$$,
  'five pending sessions, priced to the package total, answered by one deadline');

select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select lives_ok($$select public.create_booking((select svc_session from t), (select d10_1030 from t), 1, (select addr_c2 from t))$$,
  'another patient requests a session overlapping package session 3 (pending requests may overlap)');
select lives_ok($$select public.create_booking((select svc_session from t), (select d10_14 from t), 1, (select addr_c2 from t))$$,
  'the other patient also requests a free afternoon slot');

set local role anon;
select is(public.is_provider_free('55555555-5555-4555-8555-555555555555', (select d9_10 from t), 60), true,
  'pending requests do not hold a slot: the time is still shown as free');
set local role authenticated;

select set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
select is((select count(*)::int from public.booking_packages), 1, 'the physiotherapist sees the package addressed to them');
select is(public.respond_to_booking((select id from public.bookings where starts_at = (select d8_10 from t)), true),
  'confirmed'::public.booking_status, 'accepting one session answers the package');
select is((select count(*)::int from public.bookings where package_id is not null and status = 'confirmed'), 5,
  'all five package sessions are confirmed together');
select is((select status::text from public.bookings where starts_at = (select d10_1030 from t)), 'rejected',
  'the overlapping pending request is rejected automatically');
select is((select status::text from public.bookings where starts_at = (select d10_14 from t)), 'pending',
  'a non-overlapping pending request is left alone');

reset role;
select ok(exists (select 1 from public.notifications
                  where user_id = '33333333-3333-4333-8333-333333333333' and type = 'booking.rejected'),
  'the other patient is told the time is no longer available');
set local role anon;
select is(public.is_provider_free('55555555-5555-4555-8555-555555555555', (select d9_10 from t), 60), false,
  'confirmed package sessions show as busy');
set local role authenticated;

-- Privacy of packages
select set_config('request.jwt.claims', '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}', true);
select is((select count(*)::int from public.booking_packages), 0, 'outsiders cannot see packages');
select is((select count(*)::int from public.bookings), 0, 'outsiders cannot see bookings');
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select is((select count(*)::int from public.booking_packages), 0, 'another customer cannot see someone else''s package');
select throws_ok($$insert into public.booking_packages (customer_id, provider_id, category_id, title, sessions_total, session_minutes, price_pkr)
                   values ('33333333-3333-4333-8333-333333333333', '55555555-5555-4555-8555-555555555555', 1, 'Free', 2, 60, 2)$$,
  '42501', null, 'packages cannot be written directly');

-- Follow-ups ----------------------------------------------------------------------
select throws_ok($$select public.request_follow_up((select id from public.bookings where starts_at = (select d10_14 from t)), (select d14_10 from t))$$,
  '55000', null, 'a follow-up needs a confirmed or completed visit');
select set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
select is(public.respond_to_booking((select id from public.bookings where starts_at = (select d10_14 from t)), true),
  'confirmed'::public.booking_status, 'the physiotherapist accepts the afternoon session');
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select lives_ok($$select public.request_follow_up((select id from public.bookings where starts_at = (select d10_14 from t)),
                                                  (select d14_10 from t), 'Review exercises')$$,
  'the patient requests a follow-up session');
select results_eq($$select follow_up_of = (select id from public.bookings where starts_at = (select d10_14 from t)),
                           pricing_unit::text, total_price_pkr, status::text
                    from public.bookings where starts_at = (select d14_10 from t)$$,
  $$values (true, 'per_session'::text, 3000, 'pending'::text)$$,
  'the follow-up is linked to the earlier visit and priced on the server');
select set_config('request.jwt.claims', '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}', true);
select throws_ok($$select public.request_follow_up((select id from public.bookings limit 1), now() + interval '9 days')$$,
  'GS001', null, 'an unverified user cannot request follow-ups');

-- Package cancellation
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$select public.cancel_package((select id from public.booking_packages), null)$$,
  '22023', null, 'cancelling a confirmed package needs a reason');
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select throws_ok($$select public.cancel_package((select id from public.booking_packages where customer_id = '11111111-1111-4111-8111-111111111111'), 'Not mine')$$,
  '42501', null, 'only package participants can cancel it');
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select is(public.cancel_package((select id from public.booking_packages), 'Patient travelling (dummy)'), 5,
  'the customer cancels the remaining five sessions');
set local role anon;
select is(public.is_provider_free('55555555-5555-4555-8555-555555555555', (select d9_10 from t), 60), true,
  'cancelled sessions free the calendar again');
set local role authenticated;

-- Rescheduling (house helper, hourly) --------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select lives_ok($$select public.create_booking((select svc_hourly from t), (select d7_10 from t), 2, (select addr_c1 from t), 'Dinner')$$,
  'customer 1 requests cooking 10:00-12:00');
select is(public.propose_reschedule((select id from public.bookings where customer_note = 'Dinner'), (select d7_13 from t)),
  'rescheduled', 'a customer moves their own PENDING request directly');
select results_eq($$select starts_at = (select d7_13 from t), ends_at - starts_at, reschedule_count::int
                    from public.bookings where customer_note = 'Dinner'$$,
  $$values (true, interval '2 hours', 1)$$, 'the request moved to 13:00-15:00 and the change is counted');

select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is(public.respond_to_booking((select id from public.bookings where customer_note = 'Dinner'), true),
  'confirmed'::public.booking_status, 'the helper accepts 13:00-15:00');

select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select lives_ok($$select public.create_booking((select svc_hourly from t), (select d7_16 from t), 1, (select addr_c2 from t), 'Tea party')$$,
  'customer 2 requests 16:00-17:00 (pending)');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select is(public.propose_reschedule((select id from public.bookings where customer_note = 'Dinner'), (select d7_16 from t), 'Guests arrive late'),
  'proposed', 'moving a CONFIRMED booking is only a proposal');
select is((select starts_at = (select d7_13 from t) from public.bookings where customer_note = 'Dinner'), true,
  'the booking keeps its time until the other party agrees');
select throws_ok($$select public.respond_to_reschedule((select id from public.bookings where customer_note = 'Dinner'), true)$$,
  '42501', null, 'the proposer cannot accept their own proposal');

select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is(public.respond_to_reschedule((select id from public.bookings where customer_note = 'Dinner'), true),
  'rescheduled', 'the helper accepts the new time');
select results_eq($$select starts_at = (select d7_16 from t), proposed_starts_at is null, reschedule_count::int
                    from public.bookings where customer_note = 'Dinner'$$,
  $$values (true, true, 2)$$, 'the booking now runs 16:00-18:00 and the proposal is cleared');
select is((select status::text from public.bookings where customer_note = 'Tea party'), 'rejected',
  'a pending request overlapping the new time is rejected automatically');
select throws_ok($$select public.propose_reschedule((select id from public.bookings where customer_note = 'Dinner'), (select d7_21 from t))$$,
  'GS003', null, 'a new time must be inside the provider''s availability');

select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select lives_ok($$select public.create_booking((select svc_hourly from t), (select d7_10 from t), 1, (select addr_c2 from t), 'Breakfast')$$,
  'customer 2 requests 10:00-11:00');
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is(public.respond_to_booking((select id from public.bookings where customer_note = 'Breakfast'), true),
  'confirmed'::public.booking_status, 'the helper confirms 10:00-11:00 for customer 2');
select is(public.propose_reschedule((select id from public.bookings where customer_note = 'Dinner'), (select d7_10 from t)),
  'proposed', 'the helper proposes moving customer 1 to 10:00');
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$select public.respond_to_reschedule((select id from public.bookings where customer_note = 'Dinner'), true)$$,
  'GS004', null, 'a proposal that would double-book the provider cannot be accepted');
select is(public.respond_to_reschedule((select id from public.bookings where customer_note = 'Dinner'), false),
  'declined', 'the customer declines instead');
select results_eq($$select starts_at = (select d7_16 from t), proposed_starts_at is null from public.bookings where customer_note = 'Dinner'$$,
  $$values (true, true)$$, 'a declined proposal leaves the original time');
select throws_ok($$select public.request_follow_up((select id from public.bookings where customer_note = 'Dinner'), (select d14_10 from t))$$,
  '22023', null, 'follow-ups are only for nursing and physiotherapy');

-- Expiry ----------------------------------------------------------------------------
select lives_ok($$select public.create_booking((select svc_hourly from t), (select d7_08 from t), 1, (select addr_c1 from t), 'Early')$$,
  'customer 1 requests 08:00-09:00');
reset role;
update public.bookings set response_due_at = now() - interval '1 minute' where customer_note = 'Early';
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is(public.respond_to_booking((select id from public.bookings where customer_note = 'Early'), true),
  'expired'::public.booking_status, 'a request answered after its deadline expires instead of being confirmed');
select throws_ok($$select public.expire_stale_bookings()$$, '42501', null, 'only the server can run the expiry job');

-- Live-in agreement blocks hourly bookings --------------------------------------------
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select throws_ok($$select public.create_employment_request((select svc_live_in from t), (select live_start from t), null,
                     array[1,2,3,4,5,6]::smallint[], null, null, true, true, 'Cooking and cleaning (dummy)', 0::smallint, 30::smallint,
                     (select addr_c2 from t), null, 1::smallint)$$,
  '22023', null, 'the weekly holiday cannot be a working day');
select lives_ok($$select public.create_employment_request((select svc_live_in from t), (select live_start from t), null,
                    array[1,2,3,4,5,6]::smallint[], null, null, true, true, 'Cooking and cleaning (dummy)', 0::smallint, 30::smallint,
                    (select addr_c2 from t), null, 0::smallint, 'Private room with fan (dummy)', 'Three meals a day', 14::smallint)$$,
  'customer 2 requests a live-in helper with room, food, Sunday off and annual leave');
select results_eq($$select e.weekly_holiday::int, e.room_details, e.food_details, e.annual_leave_days::int,
                           b.response_due_at between now() + interval '71 hours' and now() + interval '73 hours'
                    from public.bookings b join public.employment_details e on e.booking_id = b.id
                    where b.engagement_type = 'live_in'$$,
  $$values (0, 'Private room with fan (dummy)'::text, 'Three meals a day'::text, 14, true)$$,
  'the terms are stored and the helper has 72 hours to answer');
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is(public.respond_to_booking((select id from public.bookings where engagement_type = 'live_in'), true),
  'confirmed'::public.booking_status, 'the helper accepts the live-in agreement');
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$select public.create_booking((select svc_hourly from t), (select d25_10 from t), 1, (select addr_c1 from t))$$,
  'GS004', null, 'an active live-in agreement blocks hourly bookings during it');

set local role anon;
select is(public.is_provider_free('22222222-2222-4222-8222-222222222222', (select d25_10 from t), 60), false,
  'public availability shows the helper as busy during the live-in agreement');
select is(public.is_provider_free('22222222-2222-4222-8222-222222222222', (select d7_12 from t), 60), true,
  'public availability shows a free gap between bookings');
select is(public.is_provider_free('22222222-2222-4222-8222-222222222222', (select d7_1630 from t), 30), false,
  'public availability shows a confirmed visit as busy');
select is(public.is_provider_free('22222222-2222-4222-8222-222222222222', (select d7_21 from t), 60), false,
  'public availability respects working hours');
select is((select count(*)::int from public.provider_calendar_signals where provider_id = '22222222-2222-4222-8222-222222222222'), 1,
  'a public calendar-changed signal exists for real-time updates');
select is((select count(*)::int from information_schema.columns
           where table_schema = 'public' and table_name = 'provider_calendar_signals'), 2,
  'the signal carries only a provider id and a timestamp');
set local role authenticated;

-- Notice
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select throws_ok($$select public.give_employment_notice((select id from public.bookings where engagement_type = 'live_in'), (select last_day from t), 'no')$$,
  '22023', null, 'notice needs a reason');
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$select public.give_employment_notice((select id from public.bookings where engagement_type = 'live_in'), (select last_day from t), 'Not my agreement')$$,
  '42501', null, 'outsiders cannot end an agreement');
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select lives_ok($$select public.give_employment_notice((select id from public.bookings where engagement_type = 'live_in'), (select last_day from t),
                                                       'Returning to my home town (dummy)')$$,
  'the helper gives notice');
select results_eq($$select e.end_date = (select last_day from t), e.terminated_by, e.notice_given_at is not null
                    from public.employment_details e join public.bookings b on b.id = e.booking_id where b.engagement_type = 'live_in'$$,
  $$values (true, '22222222-2222-4222-8222-222222222222'::uuid, true)$$,
  'the agreement now ends on the last working day and records who gave notice');
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select lives_ok($$select public.create_booking((select svc_hourly from t), (select d45_10 from t), 1, (select addr_c1 from t))$$,
  'after the agreement ends, hourly bookings are possible again');

-- Request cap -----------------------------------------------------------------------
reset role;
insert into public.bookings (customer_id, provider_id, service_id, category_id, engagement_type, pricing_unit,
                             unit_price_pkr, quantity, total_price_pkr, starts_at, ends_at, address_id, city_id, area_name)
select '33333333-3333-4333-8333-333333333333', '55555555-5555-4555-8555-555555555555', svc_session, cat_physio, 'one_time', 'per_session',
       3000, 1, 3000, d90_10 + make_interval(days => i), d90_10 + make_interval(days => i, hours => 1), addr_c2,
       (select id from public.cities where slug = 'test-city'), 'Test Town'
from t, generate_series(1, 20) i;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select throws_ok($$select public.create_booking((select svc_session from t), (select d45_10 from t), 1, (select addr_c2 from t))$$,
  '55000', null, 'a customer cannot have more than 20 open requests');

select * from finish();
rollback;
