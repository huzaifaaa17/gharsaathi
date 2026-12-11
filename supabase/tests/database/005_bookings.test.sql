-- pgTAP tests for migration 5: bookings, employment, overlap prevention,
-- address reveal, cancellation, payment status.
begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

-- Fixtures ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'cust@test.local',  '{"display_name":"Cust"}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'help@test.local',  '{"display_name":"Helper","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-8444-444444444444', 'root@test.local',  '{"display_name":"Root"}', 'authenticated', 'authenticated'),
  ('66666666-6666-4666-8666-666666666666', 'unver@test.local', '{"display_name":"Unverified"}', 'authenticated', 'authenticated');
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
select pg_temp.make_verified('11111111-1111-4111-8111-111111111111');
select pg_temp.make_verified('22222222-2222-4222-8222-222222222222');
insert into public.addresses (user_id, address_line, area_id, is_primary)
  values ('66666666-6666-4666-8666-666666666666', 'Flat 2, Other Street', (select id from public.areas where slug = 'test-area'), true);
update public.provider_profiles set is_listed = true where user_id = '22222222-2222-4222-8222-222222222222';

insert into public.availability (provider_id, weekday, start_time, end_time)
  select '22222222-2222-4222-8222-222222222222', d, '08:00', '20:00' from generate_series(0, 6) d;

insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr)
  values ('22222222-2222-4222-8222-222222222222', (select id from public.service_categories where slug = 'cooking'), 'Cooking', 'hourly', 1000);
insert into public.provider_services (provider_id, category_id, title, engagement_type, pricing_unit, price_pkr)
  values ('22222222-2222-4222-8222-222222222222', (select id from public.service_categories where slug = 'cleaning'), 'Live-in', 'live_in', 'monthly', 45000);

create temp table t as
select
  (select id from public.provider_services where pricing_unit = 'hourly' and provider_id = '22222222-2222-4222-8222-222222222222') as svc_hourly,
  (select id from public.provider_services where engagement_type = 'live_in' and provider_id = '22222222-2222-4222-8222-222222222222') as svc_live_in,
  (select id from public.addresses where user_id = '11111111-1111-4111-8111-111111111111') as addr_c,
  (select id from public.addresses where user_id = '66666666-6666-4666-8666-666666666666') as addr_u,
  ((now() at time zone 'Asia/Karachi')::date + 7 + time '10:00') at time zone 'Asia/Karachi' as d7_10,
  ((now() at time zone 'Asia/Karachi')::date + 7 + time '11:00') at time zone 'Asia/Karachi' as d7_11,
  ((now() at time zone 'Asia/Karachi')::date + 7 + time '21:00') at time zone 'Asia/Karachi' as d7_21,
  ((now() at time zone 'Asia/Karachi')::date + 40 + time '10:00') at time zone 'Asia/Karachi' as d40_10,
  (now() at time zone 'Asia/Karachi')::date + 30 as d30;
grant select on t to anon, authenticated;

-- Unverified and anonymous users -----------------------------------------------------
set local role anon;
select throws_ok($$select public.create_booking((select svc_hourly from t), (select d7_10 from t), 2, (select addr_u from t))$$,
  '42501', null, 'anon cannot create bookings');
select throws_ok($$select * from public.bookings$$, '42501', null, 'anon cannot read bookings');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}', true);
select throws_ok($$select public.create_booking((select svc_hourly from t), (select d7_10 from t), 2, (select addr_u from t))$$,
  'GS001', null, 'customers must be identity-verified before booking');

-- Verified customer -------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$select public.create_booking((select svc_hourly from t), (select d7_10 from t), 2, (select addr_u from t))$$,
  '42501', null, 'cannot book with someone else''s address');
select throws_ok($$select public.create_booking((select svc_hourly from t), now() - interval '1 day', 2, (select addr_c from t))$$,
  '22023', null, 'cannot book in the past');
select throws_ok($$select public.create_booking((select svc_hourly from t), (select d7_21 from t), 2, (select addr_c from t))$$,
  'GS003', null, 'cannot book outside the provider''s weekly availability');
select throws_ok($$select public.create_booking((select svc_hourly from t), (select d7_10 from t), 1.25, (select addr_c from t))$$,
  '22023', null, 'hours must be in half-hour steps');
select throws_ok($$select public.create_booking((select svc_live_in from t), (select d7_10 from t), 1, (select addr_c from t))$$,
  '22023', null, 'employment services need an employment request');

select lives_ok($$select public.create_booking((select svc_hourly from t), (select d7_10 from t), 2, (select addr_c from t), 'Two dishes')$$,
  'verified customer requests 10:00-12:00');
select results_eq(
  $$select status::text, total_price_pkr, ends_at - starts_at from public.bookings where starts_at = (select d7_10 from t)$$,
  $$values ('pending'::text, 2000, interval '2 hours')$$,
  'price and end time are computed on the server');
select lives_ok($$select public.create_booking((select svc_hourly from t), (select d7_11 from t), 1, (select addr_c from t))$$,
  'an overlapping PENDING request is allowed (11:00-12:00)');

select throws_ok($$insert into public.bookings (customer_id, provider_id, category_id, engagement_type, pricing_unit,
                     unit_price_pkr, quantity, total_price_pkr, starts_at, ends_at, address_id, area_id, status)
                   select '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', 1, 'one_time', 'hourly',
                     1, 1, 1, d7_10, d7_11, addr_c, 1, 'confirmed' from t$$,
  '42501', null, 'clients cannot insert bookings directly');
select throws_ok($$update public.bookings set status = 'confirmed'$$, '42501', null, 'clients cannot change booking status directly');
select throws_ok($$update public.bookings set total_price_pkr = 1$$, '42501', null, 'clients cannot change the price');
select throws_ok($$select public.respond_to_booking((select id from public.bookings where starts_at = (select d7_10 from t)), true)$$,
  '42501', null, 'customers cannot accept their own requests');

-- Provider ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is((select count(*)::int from public.bookings), 2, 'provider sees requests addressed to them');
select is((select count(*)::int from public.addresses where id = (select addr_c from t)), 0,
  'provider cannot see the customer address while the booking is pending');
select is((select count(*)::int from public.seeker_profiles), 0, 'provider cannot see household details before confirmation');
select ok((select count(*) from public.notifications where type = 'booking.requested') = 2, 'provider is notified of new requests');

select is(public.respond_to_booking((select id from public.bookings where starts_at = (select d7_10 from t)), true, 'See you then'),
  'confirmed'::public.booking_status, 'provider accepts 10:00-12:00');
select is((select count(*)::int from public.addresses where id = (select addr_c from t)), 1,
  'the customer address is revealed after confirmation');
select is((select count(*)::int from public.seeker_profiles), 1, 'household details are shared after confirmation');
select is((select status::text from public.bookings where starts_at = (select d7_11 from t)), 'rejected',
  'accepting one request automatically rejects the overlapping pending request');
select throws_ok($$select public.complete_booking((select id from public.bookings where starts_at = (select d7_10 from t)))$$,
  '55000', null, 'a booking cannot be completed before it starts');

-- Database-level guarantee, independent of the RPCs.
reset role;
select throws_ok($$insert into public.bookings (customer_id, provider_id, category_id, engagement_type, pricing_unit,
                     unit_price_pkr, quantity, total_price_pkr, starts_at, ends_at, address_id, area_id, status)
                   select '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222',
                     (select id from public.service_categories where slug = 'cooking'), 'one_time', 'hourly',
                     1000, 1, 1000, d7_11, d7_11 + interval '1 hour', addr_c,
                     (select id from public.areas where slug = 'test-area'), 'confirmed' from t$$,
  '23P01', null, 'the exclusion constraint rejects overlapping confirmed bookings even for privileged writes');
set local role authenticated;

-- Other users ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}', true);
select is((select count(*)::int from public.bookings), 0, 'outsiders cannot see bookings');
select is((select count(*)::int from public.addresses where user_id = '11111111-1111-4111-8111-111111111111'), 0,
  'outsiders cannot see a customer address');

-- Cancellation ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select lives_ok($$select public.create_booking((select svc_hourly from t), (select d7_10 from t) + interval '5 hours', 1, (select addr_c from t))$$,
  'customer requests a separate 15:00-16:00 slot');
select lives_ok($$select public.cancel_booking((select id from public.bookings where starts_at = (select d7_10 from t) + interval '5 hours'), null)$$,
  'customer can cancel a pending request without a reason');
select is((select cancelled_by from public.bookings where starts_at = (select d7_10 from t) + interval '5 hours'),
  '11111111-1111-4111-8111-111111111111'::uuid, 'cancellation records who cancelled');
select throws_ok($$select public.cancel_booking((select id from public.bookings where starts_at = (select d7_10 from t)), '')$$,
  '22023', null, 'cancelling a confirmed booking requires a reason');

-- Cash payment status ------------------------------------------------------------------
select lives_ok($$select public.set_booking_payment_status((select id from public.bookings where starts_at = (select d7_10 from t)), 'paid')$$,
  'a participant can mark cash as paid');
select throws_ok($$select public.set_booking_payment_status((select id from public.bookings where starts_at = (select d7_10 from t)), 'disputed', 'no')$$,
  '22023', null, 'a dispute needs a description');
select lives_ok($$select public.set_booking_payment_status((select id from public.bookings where starts_at = (select d7_10 from t)), 'disputed', 'Paid only half (dummy)')$$,
  'a participant can dispute a payment');
select throws_ok($$select public.set_booking_payment_status((select id from public.bookings where starts_at = (select d7_10 from t)), 'paid')$$,
  '55000', null, 'only an admin can resolve a dispute');

select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select lives_ok($$select public.admin_set_payment_status((select id from public.bookings where starts_at = (select d7_10 from t)), 'paid', 'Both parties confirmed (dummy)')$$,
  'admin resolves the dispute');
select ok(exists (select 1 from public.admin_audit_logs where action = 'booking.payment_status'), 'payment resolution is audited');

-- Employment (live-in) -----------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$select public.create_employment_request((select svc_live_in from t), (select d30 from t), null,
                     array[1,2,3,4,5,6]::smallint[], null, null, false, true, 'Cleaning and laundry', 7::smallint, 14::smallint, (select addr_c from t))$$,
  '22023', null, 'live-in employment requires accommodation');
select lives_ok($$select public.create_employment_request((select svc_live_in from t), (select d30 from t), null,
                    array[1,2,3,4,5,6]::smallint[], null, null, true, true, 'Cleaning and laundry', 7::smallint, 14::smallint, (select addr_c from t))$$,
  'customer requests open-ended live-in employment');
select results_eq(
  $$select b.total_price_pkr, e.monthly_salary_pkr, b.ends_at is null
    from public.bookings b join public.employment_details e on e.booking_id = b.id where b.engagement_type = 'live_in'$$,
  $$values (45000, 45000, true)$$,
  'employment agreement stores the monthly salary from the service');

select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is(public.respond_to_booking((select id from public.bookings where engagement_type = 'live_in'), true),
  'confirmed'::public.booking_status, 'provider accepts the live-in agreement');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$select public.create_booking((select svc_hourly from t), (select d40_10 from t), 1, (select addr_c from t))$$,
  'GS004', null, 'a confirmed live-in placement blocks one-off bookings during it');

set local role anon;
select is((select count(*)::int from public.get_provider_busy_periods('22222222-2222-4222-8222-222222222222',
            (select d7_10 from t) - interval '1 day', (select d7_10 from t) + interval '60 days')), 2,
  'public busy periods show times only (one-off + live-in)');
reset role;

select ok((select count(*) > 0 and bool_and(b.city_id = a.city_id and b.area_name = a.area_name)
           from public.bookings b join public.addresses a on a.id = b.address_id),
  'bookings copy the city and typed town from the address');

select * from finish();
rollback;
