-- pgTAP tests for migration 21: a user removes one of their own roles.
begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

-- Fixtures ---------------------------------------------------------------------
-- A: customer AND house helper. C: another customer. N: house helper AND nurse.
-- R: admin who is also a customer.
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'both@test.local',  '{"display_name":"Both"}', 'authenticated', 'authenticated'),
  ('cccccccc-0000-4000-8000-000000000001', 'cust@test.local',  '{"display_name":"Cust"}', 'authenticated', 'authenticated'),
  ('eeeeeeee-0000-4000-8000-000000000001', 'two@test.local',   '{"display_name":"Two","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('ffffffff-0000-4000-8000-000000000001', 'root@test.local',  '{"display_name":"Root"}', 'authenticated', 'authenticated');
insert into public.user_roles (user_id, role) values
  ('aaaaaaaa-0000-4000-8000-000000000001', 'house_helper'),
  ('eeeeeeee-0000-4000-8000-000000000001', 'nurse'),
  ('ffffffff-0000-4000-8000-000000000001', 'admin');

insert into public.cities (slug, name) values ('role-city', 'Role City');
insert into public.areas (city_id, slug, name) select id, 'role-area', 'Role Area' from public.cities where slug = 'role-city';

create function pg_temp.verify(p_uid uuid) returns void language sql as $$
  with a as (
    insert into public.addresses (user_id, address_line, area_id, is_primary)
    values (p_uid, 'House 1, Test Street', (select id from public.areas where slug = 'role-area'), true)
    returning id
  )
  insert into public.identity_verifications (user_id, full_legal_name, cnic_masked, cnic_front_path, cnic_back_path,
    photo_path, residential_address_id, consent_given_at, consent_version, status, submitted_at)
  select p_uid, 'Dummy Person', '00000-*******-0', p_uid || '/f.jpg', p_uid || '/b.jpg', p_uid || '/p.jpg', a.id, now(), 'test', 'verified', now()
  from a;
$$;
select pg_temp.verify('aaaaaaaa-0000-4000-8000-000000000001');
select pg_temp.verify('cccccccc-0000-4000-8000-000000000001');
select pg_temp.verify('eeeeeeee-0000-4000-8000-000000000001');

-- A is listed with a cooking service; N offers cooking (helper only) and
-- elderly assistance (helper or nurse).
update public.provider_profiles set is_listed = true
 where user_id in ('aaaaaaaa-0000-4000-8000-000000000001', 'eeeeeeee-0000-4000-8000-000000000001');
insert into public.provider_services (id, provider_id, category_id, title, engagement_type, pricing_unit, price_pkr) values
  ('aaaaaaaa-5555-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001',
   (select id from public.service_categories where slug = 'cooking'), 'Home cooking', 'one_time', 'hourly', 800),
  ('eeeeeeee-5555-4000-8000-000000000001', 'eeeeeeee-0000-4000-8000-000000000001',
   (select id from public.service_categories where slug = 'cooking'), 'Cooking', 'one_time', 'hourly', 800),
  ('eeeeeeee-5555-4000-8000-000000000002', 'eeeeeeee-0000-4000-8000-000000000001',
   (select id from public.service_categories where slug = 'elderly-assistance'), 'Elderly care', 'one_time', 'hourly', 1200);

-- C booked A (confirmed) and C reviewed an earlier, completed visit.
create function pg_temp.book(p_id uuid, p_status public.booking_status, p_start timestamptz) returns void language sql as $$
  insert into public.bookings (id, customer_id, provider_id, service_id, category_id, engagement_type, pricing_unit,
    unit_price_pkr, quantity, total_price_pkr, starts_at, ends_at, address_id, status, response_due_at)
  select p_id, 'cccccccc-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001',
         s.id, s.category_id, 'one_time', 'hourly', 800, 2, 1600, p_start, p_start + interval '2 hours',
         (select id from public.addresses where user_id = 'cccccccc-0000-4000-8000-000000000001'), p_status, p_start
  from public.provider_services s where s.id = 'aaaaaaaa-5555-4000-8000-000000000001';
$$;
select pg_temp.book('bbbbbbbb-0000-4000-8000-000000000001', 'completed', now() - interval '10 days');
select pg_temp.book('bbbbbbbb-0000-4000-8000-000000000002', 'confirmed', now() + interval '2 days');
insert into public.reviews (booking_id, customer_id, provider_id, rating, comment)
values ('bbbbbbbb-0000-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001',
        'aaaaaaaa-0000-4000-8000-000000000001', 5, 'Great cooking, very punctual.');

-- C posted a job; A applied to it.
insert into public.job_posts (id, customer_id, title, category_ids, engagement_type, monthly_salary_pkr, city_id,
  area_name, working_days, accommodation_provided, start_date, responsibilities)
select 'aaaaaaaa-7777-4000-8000-000000000001', 'cccccccc-0000-4000-8000-000000000001', 'Live-in cook',
       array[(select id from public.service_categories where slug = 'cooking')]::smallint[], 'live_in', 40000,
       (select id from public.cities where slug = 'role-city'), 'Town', array[1, 2, 3]::smallint[], true,
       current_date + 30, 'Cooking for a family of four, every day.';
insert into public.job_applications (id, job_id, worker_id, status)
values ('aaaaaaaa-8888-4000-8000-000000000001', 'aaaaaaaa-7777-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'applied');

-- Permissions ------------------------------------------------------------------
set local role anon;
select throws_ok($$select public.remove_my_role('customer')$$, '42501', null, 'anonymous visitors cannot call it');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select public.remove_my_role('admin')$$, '42501', null, 'the admin role can never be removed here');
select throws_ok($$select public.remove_my_role('nurse')$$, '22023', 'You do not have this role.', 'cannot remove a role you do not have');
select throws_ok($$delete from public.user_roles where role = 'house_helper'$$, '42501', null, 'roles cannot be deleted directly');

-- Provider role: unfinished work blocks the removal --------------------------
select throws_ok($$select public.remove_my_role('house_helper')$$, '55000',
  'Finish or cancel your pending and confirmed bookings for this work first.', 'a confirmed booking as provider blocks it');
reset role;
update public.bookings set status = 'cancelled', cancelled_by = 'cccccccc-0000-4000-8000-000000000001', cancelled_at = now()
 where id = 'bbbbbbbb-0000-4000-8000-000000000002';
set local role authenticated;
select throws_ok($$select public.remove_my_role('house_helper')$$, '55000',
  'Withdraw your active job applications first.', 'an active job application blocks it');
reset role;
update public.job_applications set status = 'withdrawn' where id = 'aaaaaaaa-8888-4000-8000-000000000001';
set local role authenticated;

select lives_ok($$select public.remove_my_role('house_helper')$$, 'A stops working as a house helper');
select results_eq($$select role::text from public.user_roles order by 1$$, $$values ('customer')$$, 'only the customer role is left');
reset role;
select is((select is_listed from public.provider_profiles where user_id = 'aaaaaaaa-0000-4000-8000-000000000001'), false, 'the listing is hidden');
select is((select is_active from public.provider_services where id = 'aaaaaaaa-5555-4000-8000-000000000001'), false, 'the service is switched off');
select is(private.is_provider_public('aaaaaaaa-0000-4000-8000-000000000001'), false, 'A no longer appears publicly as a provider');
select ok(exists (select 1 from public.provider_profiles where user_id = 'aaaaaaaa-0000-4000-8000-000000000001'), 'the provider profile is kept');
select ok(exists (select 1 from public.provider_services where id = 'aaaaaaaa-5555-4000-8000-000000000001'), 'the service row is kept for history');

-- Past activity stays visible to the other person ------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((select count(*)::int from public.bookings where provider_id = 'aaaaaaaa-0000-4000-8000-000000000001'), 2,
  'the customer still sees both past bookings with A');
select is((select count(*)::int from public.reviews where provider_id = 'aaaaaaaa-0000-4000-8000-000000000001'), 1,
  'the customer still sees their review');
select is((select status::text from public.job_applications where id = 'aaaaaaaa-8888-4000-8000-000000000001'), 'withdrawn',
  'the job history is kept');

-- The last role cannot be removed; the role can be added back -----------------
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select public.remove_my_role('customer')$$, '22023',
  'You need at least one role. This is your only role.', 'the last role cannot be removed');
select lives_ok($$select public.request_role('house_helper')$$, 'the house helper role can be added back');
select is((select count(*)::int from public.provider_services where provider_id = 'aaaaaaaa-0000-4000-8000-000000000001'), 1,
  'the old service is still there (inactive) after re-adding the role');

-- Customer role: open job posts and active bookings block it --------------------
select set_config('request.jwt.claims', '{"sub":"cccccccc-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$select public.request_role('house_helper')$$, 'C also becomes a house helper');
select throws_ok($$select public.remove_my_role('customer')$$, '55000', 'Close your open job posts first.', 'an open job post blocks it');
select lives_ok($$select public.close_job_post('aaaaaaaa-7777-4000-8000-000000000001')$$, 'C closes the job post');
reset role;
select pg_temp.book('bbbbbbbb-0000-4000-8000-000000000003', 'pending', now() + interval '3 days');
set local role authenticated;
select throws_ok($$select public.remove_my_role('customer')$$, '55000',
  'Finish or cancel your pending and confirmed bookings as a customer first.', 'a pending booking as customer blocks it');
reset role;
update public.bookings set status = 'expired' where id = 'bbbbbbbb-0000-4000-8000-000000000003';
set local role authenticated;
select lives_ok($$select public.remove_my_role('customer')$$, 'C stops being a customer');
select results_eq($$select role::text from public.user_roles order by 1$$, $$values ('house_helper')$$, 'only the house helper role is left');
select is((select count(*)::int from public.bookings where customer_id = 'cccccccc-0000-4000-8000-000000000001'), 3,
  'C still sees the bookings made as a customer');

-- Two provider roles: only services the remaining role cannot offer go off -------
select set_config('request.jwt.claims', '{"sub":"eeeeeeee-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$select public.remove_my_role('house_helper')$$, 'N keeps nursing and drops house help');
reset role;
select is((select is_active from public.provider_services where id = 'eeeeeeee-5555-4000-8000-000000000001'), false,
  'cooking (house helpers only) is switched off');
select is((select is_active from public.provider_services where id = 'eeeeeeee-5555-4000-8000-000000000002'), true,
  'elderly assistance (nurses may offer it) stays on');
select is((select is_listed from public.provider_profiles where user_id = 'eeeeeeee-0000-4000-8000-000000000001'), true,
  'N stays listed as a nurse');

-- Admin: may drop the customer role, keeps admin -------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"ffffffff-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$select public.remove_my_role('customer')$$, 'an admin can drop their customer role');
select results_eq($$select role::text from public.user_roles where user_id = 'ffffffff-0000-4000-8000-000000000001' order by 1$$, $$values ('admin')$$, 'the admin role remains');

select * from finish();
rollback;
