-- pgTAP security audit: one section per audit question, plus the hardening
-- fixes in migration 9. All identities are dummy data.
begin;
create extension if not exists pgtap with schema extensions;
select plan(51);

-- Fixtures ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'c1@test.local',    '{"display_name":"Customer One"}', 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'c2@test.local',    '{"display_name":"Customer Two"}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'helper@test.local','{"display_name":"Helper","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('55555555-5555-4555-8555-555555555555', 'nurse@test.local', '{"display_name":"Nurse","signup_role":"nurse"}', 'authenticated', 'authenticated'),
  ('77777777-7777-4777-8777-777777777777', 'physio@test.local','{"display_name":"Physio","signup_role":"physiotherapist"}', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-8444-444444444444', 'root@test.local',  '{"display_name":"Root"}', 'authenticated', 'authenticated'),
  ('99999999-9999-4999-8999-999999999999', 'sneaky@test.local','{"display_name":"Sneaky","signup_role":"admin","role":"admin","is_admin":true}', 'authenticated', 'authenticated');
insert into public.user_roles (user_id, role) values ('44444444-4444-4444-8444-444444444444', 'admin');

insert into public.cities (slug, name) values ('audit-city', 'Audit City');
insert into public.areas (city_id, slug, name) select id, 'audit-area', 'Audit Area' from public.cities where slug = 'audit-city';

create function pg_temp.make_verified(p_uid uuid) returns void language sql as $$
  with a as (
    insert into public.addresses (user_id, address_line, area_id, is_primary)
    values (p_uid, 'House 1, Dummy Street', (select id from public.areas where slug = 'audit-area'), true)
    returning id
  )
  insert into public.identity_verifications (user_id, full_legal_name, cnic_masked, cnic_front_path, cnic_back_path,
    photo_path, residential_address_id, consent_given_at, consent_version, status)
  select p_uid, 'Dummy Person', '00000-*******-0', p_uid || '/f.jpg', p_uid || '/b.jpg', p_uid || '/p.jpg', a.id, now(), 'test', 'verified'
  from a;
$$;
select pg_temp.make_verified(u) from unnest(array[
  '11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333',
  '22222222-2222-4222-8222-222222222222', '55555555-5555-4555-8555-555555555555',
  '77777777-7777-4777-8777-777777777777']::uuid[]) u;
update public.user_private set phone = '+923001111111' where user_id = '11111111-1111-4111-8111-111111111111';
update public.provider_profiles set is_listed = true;

insert into public.availability (provider_id, weekday, start_time, end_time)
  select '22222222-2222-4222-8222-222222222222', d, '08:00', '20:00' from generate_series(0, 6) d;
insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr)
  values ('22222222-2222-4222-8222-222222222222', (select id from public.service_categories where slug = 'cooking'), 'Cooking', 'hourly', 1000);
insert into public.provider_services (provider_id, category_id, title, engagement_type, pricing_unit, price_pkr)
  values ('22222222-2222-4222-8222-222222222222', (select id from public.service_categories where slug = 'cleaning'), 'Permanent cleaner', 'permanent', 'monthly', 30000);

-- Fake private CNIC image record owned by the nurse (no file content).
insert into storage.objects (bucket_id, name, owner)
  values ('identity-documents', '55555555-5555-4555-8555-555555555555/cnic-front.jpg', '55555555-5555-4555-8555-555555555555');

create temp table t as
select
  (select id from public.provider_services where pricing_unit = 'hourly') as svc_hourly,
  (select id from public.provider_services where engagement_type = 'permanent') as svc_perm,
  (select id from public.addresses where user_id = '11111111-1111-4111-8111-111111111111') as addr_c1,
  (select id from public.addresses where user_id = '33333333-3333-4333-8333-333333333333') as addr_c2,
  s.d10 as start_date,
  -- first Monday and first Sunday on/after the start date (local time)
  ((s.d10 + ((8 - extract(isodow from s.d10)::int) % 7)) + time '10:00') at time zone 'Asia/Karachi' as mon_10,
  ((s.d10 + (7 - extract(isodow from s.d10)::int)) + time '10:00') at time zone 'Asia/Karachi' as sun_10
from (select (now() at time zone 'Asia/Karachi')::date + 10 as d10) s;
grant select on t to anon, authenticated;

-- Q2. RLS on every exposed table -----------------------------------------------------
select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity),
  0, 'Q2: every table in the exposed public schema has RLS enabled');
select is(
  (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('v', 'm')),
  0, 'Q2: no views in public that could bypass RLS');
select ok(
  not has_table_privilege('authenticated', 'private.identity_cnic', 'select')
  and not has_table_privilege('anon', 'private.identity_cnic', 'select'),
  'Q2: the encrypted CNIC table is not readable by any client role');

-- Q1. Foreign keys --------------------------------------------------------------------
-- (An insert for a non-provider is stopped even earlier by the eligibility
-- trigger with GS002, so assert the constraint itself.)
select ok(exists (
    select 1 from pg_constraint
    where conrelid = 'public.provider_services'::regclass and contype = 'f'
      and confrelid = 'public.provider_profiles'::regclass and confdeltype = 'c'),
  'Q1: services can only belong to a provider profile (even for privileged writes)');
select throws_ok($$insert into public.availability (provider_id, weekday, start_time, end_time)
                   values ('11111111-1111-4111-8111-111111111111', 1, '09:00', '10:00')$$,
  '23503', null, 'Q1: availability can only belong to a provider profile');
select is(
  (select count(*)::int from pg_constraint c
   where c.contype = 'f' and c.connamespace = 'public'::regnamespace
     and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1])),
  0, 'Q1: every foreign key has a covering index');

-- Q3. Customers cannot read another customer's private data ---------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select is((select count(*)::int from public.addresses where user_id = '11111111-1111-4111-8111-111111111111'), 0,
  'Q3: another customer''s addresses are invisible');
select is((select count(*)::int from public.user_private where user_id = '11111111-1111-4111-8111-111111111111'), 0,
  'Q3: another customer''s phone / legal name are invisible');
select is((select count(*)::int from public.seeker_profiles where user_id = '11111111-1111-4111-8111-111111111111'), 0,
  'Q3: another customer''s household details are invisible');
select is((select count(*)::int from public.identity_verifications where user_id = '11111111-1111-4111-8111-111111111111'), 0,
  'Q3: another customer''s identity verification is invisible');
select is((select count(*)::int from public.profiles where id = '11111111-1111-4111-8111-111111111111'), 0,
  'Q3: another customer''s profile is invisible (customers are not public)');
select lives_ok($$update public.user_private set phone = '+923009999999' where user_id = '11111111-1111-4111-8111-111111111111'$$,
  'Q3: an update aimed at another customer runs ...');
reset role;
select is((select phone from public.user_private where user_id = '11111111-1111-4111-8111-111111111111'), '+923001111111',
  'Q3: ... but changes nothing');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select throws_ok($$select suspension_reason from public.profiles$$, '42501', null,
  'Q3: suspension reasons are not readable by other users');

-- Q4. Workers cannot access another worker's CNIC -------------------------------------
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is((select count(*)::int from public.identity_verifications where user_id = '55555555-5555-4555-8555-555555555555'), 0,
  'Q4: a worker cannot read another worker''s identity record (masked CNIC included)');
select throws_ok($$select * from private.identity_cnic$$, '42501', null,
  'Q4: a worker cannot read encrypted CNIC numbers');
select throws_ok($$select public.admin_reveal_cnic('55555555-5555-4555-8555-555555555555')$$, '42501', null,
  'Q4: a worker cannot call the admin CNIC reveal');
select is((select count(*)::int from storage.objects where bucket_id = 'identity-documents'), 0,
  'Q4: a worker cannot list another worker''s CNIC images');
select set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
select is((select count(*)::int from storage.objects where bucket_id = 'identity-documents'), 1,
  'Q4: the owner can see their own CNIC image');
select is((select cnic_masked from public.identity_verifications), '00000-*******-0',
  'Q4: even the owner only gets the masked CNIC from the table');

-- Q5. Normal users cannot make themselves admin ---------------------------------------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$insert into public.user_roles (user_id, role) values ('11111111-1111-4111-8111-111111111111', 'admin')$$,
  '42501', null, 'Q5: cannot insert an admin role row');
select throws_ok($$update public.user_roles set role = 'admin' where user_id = '11111111-1111-4111-8111-111111111111'$$,
  '42501', null, 'Q5: cannot change an existing role to admin');
select throws_ok($$select public.request_role('admin')$$, '42501', null, 'Q5: cannot request the admin role');
select throws_ok($$select public.admin_set_role('11111111-1111-4111-8111-111111111111', 'admin', true, 'self-promotion')$$,
  '42501', null, 'Q5: cannot call the admin role-grant RPC');
select is(private.is_admin(), false, 'Q5: still not an admin');
select set_config('request.jwt.claims',
  '{"sub":"99999999-9999-4999-8999-999999999999","role":"authenticated","user_metadata":{"role":"admin"},"app_metadata":{"role":"admin"}}', true);
select is(private.is_admin(), false, 'Q5: admin claims in signup metadata or the JWT do not grant admin');
reset role;
select results_eq($$select role::text from public.user_roles where user_id = '99999999-9999-4999-8999-999999999999'$$,
  $$values ('customer'::text)$$, 'Q5: signup_role=admin is downgraded to customer');

-- Q6. No overlapping bookings for one provider ----------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select lives_ok($$select public.create_booking((select svc_hourly from t), (select sun_10 from t), 2, (select addr_c1 from t))$$,
  'Q6: customer 1 requests Sunday 10:00-12:00');
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select lives_ok($$select public.create_booking((select svc_hourly from t), (select sun_10 from t) + interval '1 hour', 2, (select addr_c2 from t))$$,
  'Q6: customer 2 requests an overlapping Sunday 11:00-13:00 (pending requests may overlap)');
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is(public.respond_to_booking((select id from public.bookings where customer_id = '11111111-1111-4111-8111-111111111111'), true),
  'confirmed'::public.booking_status, 'Q6: provider confirms customer 1');
select is((select status::text from public.bookings where customer_id = '33333333-3333-4333-8333-333333333333'), 'rejected',
  'Q6: customer 2''s overlapping request is rejected automatically once customer 1 is confirmed');

-- permanent / part-time employment now also blocks the calendar
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select lives_ok($$select public.create_employment_request((select svc_perm from t), (select start_date from t), null,
                    array[1,2,3,4,5]::smallint[], '09:00', '13:00', false, false, 'Daily cleaning', 0::smallint, 7::smallint, (select addr_c1 from t))$$,
  'Q6: customer 1 asks to hire the provider Mon-Fri 09:00-13:00');
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select lives_ok($$select public.create_employment_request((select svc_perm from t), (select start_date from t), null,
                    array[3,4]::smallint[], '12:00', '16:00', false, false, 'Afternoon cleaning', 0::smallint, 7::smallint, (select addr_c2 from t))$$,
  'Q6: customer 2 asks for Wed-Thu 12:00-16:00 (overlaps 12:00-13:00)');
select lives_ok($$select public.create_employment_request((select svc_perm from t), (select start_date from t), null,
                    array[6]::smallint[], '09:00', '13:00', false, false, 'Saturday cleaning', 0::smallint, 7::smallint, (select addr_c2 from t))$$,
  'Q6: customer 2 also asks for Saturdays 09:00-13:00 (no overlap)');
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is(public.respond_to_booking((select b.id from public.bookings b join public.employment_details e on e.booking_id = b.id
                                     where e.duties = 'Daily cleaning'), true),
  'confirmed'::public.booking_status, 'Q6: provider accepts the Mon-Fri job');
select is((select b.status::text from public.bookings b join public.employment_details e on e.booking_id = b.id
            where e.duties = 'Afternoon cleaning'), 'rejected',
  'Q6: an overlapping permanent job request is rejected automatically');
select is(public.respond_to_booking((select b.id from public.bookings b join public.employment_details e on e.booking_id = b.id
                                     where e.duties = 'Saturday cleaning'), true),
  'confirmed'::public.booking_status, 'Q6: a non-overlapping Saturday job can be accepted');
select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select throws_ok($$select public.create_booking((select svc_hourly from t), (select mon_10 from t), 1, (select addr_c2 from t))$$,
  'GS004', null, 'Q6: a one-off visit inside a confirmed permanent shift is refused');
select lives_ok($$select public.create_booking((select svc_hourly from t), (select mon_10 from t) + interval '5 hours', 1, (select addr_c2 from t))$$,
  'Q6: a one-off visit after the shift (15:00) is allowed');
set local role anon;
select ok((select count(*) from public.get_provider_busy_periods('22222222-2222-4222-8222-222222222222',
            (select mon_10 from t) - interval '2 hours', (select mon_10 from t) + interval '6 hours')) >= 1,
  'Q6: public busy periods include permanent shifts');
reset role;
select throws_ok($$update public.bookings b set status = 'confirmed'
                   from public.employment_details e where e.booking_id = b.id and e.duties = 'Afternoon cleaning'$$,
  'GS004', null, 'Q6: the calendar guard also stops privileged writes');

-- Q7. Unverified nurses cannot advertise nursing --------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
select throws_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr, session_minutes)
                   values ('55555555-5555-4555-8555-555555555555', (select id from public.service_categories where slug = 'nursing'),
                           'Home nursing', 'per_session', 3000, 60)$$,
  'GS002', null, 'Q7: identity-verified nurse WITHOUT a verified registration cannot list nursing');
reset role;
insert into public.professional_credentials (provider_id, credential_type, title, issuing_body, registration_number, document_path)
  values ('55555555-5555-4555-8555-555555555555', 'nursing_registration', 'PNC registration (dummy)', 'Dummy Council',
          'DUMMY-123', '55555555-5555-4555-8555-555555555555/registration.pdf');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
select throws_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr, session_minutes)
                   values ('55555555-5555-4555-8555-555555555555', (select id from public.service_categories where slug = 'nursing'),
                           'Home nursing', 'per_session', 3000, 60)$$,
  'GS002', null, 'Q7: a PENDING registration is not enough');
select lives_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr, is_active)
                  values ('55555555-5555-4555-8555-555555555555', (select id from public.service_categories where slug = 'nursing'),
                          'Draft nursing', 'hourly', 3000, false)$$,
  'Q7: an inactive draft may be saved ...');
select throws_ok($$update public.provider_services set is_active = true where title = 'Draft nursing'$$,
  'GS002', null, 'Q7: ... but cannot be activated without verification');
set local role anon;
select is((select count(*)::int from public.provider_services s join public.service_categories c on c.id = s.category_id
           where c.slug = 'nursing'), 0, 'Q7: the public sees no nursing services');
reset role;

-- Q8. Unverified physiotherapists cannot advertise physiotherapy ----------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}', true);
select throws_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr, session_minutes)
                   values ('77777777-7777-4777-8777-777777777777', (select id from public.service_categories where slug = 'physiotherapy'),
                           'Home physio', 'per_session', 4000, 45)$$,
  'GS002', null, 'Q8: physiotherapist without a verified degree/registration cannot list physiotherapy');
select throws_ok($$select public.submit_professional_credential('nursing_registration', 'Borrowed nursing licence', 'Dummy Council', 'X-1')$$,
  '42501', null, 'Q8: a physiotherapist cannot submit nursing credentials');

-- Hardening: addresses ------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$update public.addresses set address_line = 'Somewhere else' where id = (select addr_c1 from t)$$,
  '55000', null, 'a verified residential address cannot be rewritten in place');
select lives_ok($$update public.addresses set label = 'Home sweet home' where id = (select addr_c1 from t)$$,
  'the label of that address can still change');
select throws_ok($$update public.addresses set user_id = '33333333-3333-4333-8333-333333333333' where id = (select addr_c1 from t)$$,
  '42501', null, 'an address cannot be moved to another account');
reset role;

select * from finish();
rollback;
