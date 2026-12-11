-- pgTAP tests for migration 4: categories, listing gate, pricing rules,
-- availability, time off, favourites.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

-- Fixtures ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'cust@test.local',  '{"display_name":"Cust"}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'help@test.local',  '{"display_name":"Helper","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'nurse@test.local', '{"display_name":"Nurse","signup_role":"nurse"}', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-8444-444444444444', 'root@test.local',  '{"display_name":"Root"}', 'authenticated', 'authenticated'),
  ('55555555-5555-4555-8555-555555555555', 'new@test.local',   '{"display_name":"Newbie","signup_role":"house_helper"}', 'authenticated', 'authenticated');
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
select pg_temp.make_verified(u) from unnest(array[
  '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333'
]::uuid[]) u;
update public.provider_profiles set is_listed = true
  where user_id in ('22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333');

create temp table t_cat as select id, slug from public.service_categories;
grant select on t_cat to anon, authenticated;

-- Catalogue ----------------------------------------------------------------------
select results_eq(
  $$select slug from public.service_categories order by sort_order$$,
  $$values ('cooking'), ('cleaning'), ('laundry'), ('elderly-assistance'), ('nursing'), ('physiotherapy')$$,
  'all six service categories exist');
select ok((select bool_and(is_healthcare and cardinality(required_credentials) > 0)
           from public.service_categories where slug in ('nursing', 'physiotherapy')),
  'nursing and physiotherapy are healthcare categories that require credentials');

set local role anon;
select is((select count(*)::int from public.service_categories), 6, 'anon can browse the catalogue');
reset role;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$insert into public.service_categories (slug, name, allowed_roles) values ('x', 'X', '{house_helper}')$$,
  '42501', null, 'non-admins cannot add categories');

select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select lives_ok($$insert into public.service_categories (slug, name, allowed_roles, sort_order)
                  values ('gardening', 'Gardening', '{house_helper}', 7)$$, 'admins can add categories');
select ok(exists (select 1 from public.admin_audit_logs where action = 'category.insert'), 'category changes are audited');
select throws_ok($$insert into public.service_categories (slug, name, allowed_roles) values ('boss', 'Boss', '{admin}')$$,
  '23514', null, 'a category can never be offered by the admin role');

-- Listing gate -------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select lives_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr)
                  values ('22222222-2222-4222-8222-222222222222', (select id from t_cat where slug = 'cooking'),
                          'Daily cooking', 'hourly', 1000)$$,
  'a verified house helper can offer cooking');
select throws_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr)
                   values ('22222222-2222-4222-8222-222222222222', (select id from t_cat where slug = 'nursing'),
                           'Nursing', 'hourly', 3000)$$,
  'GS002', null, 'a house helper cannot offer nursing');
select throws_ok($$insert into public.provider_services (provider_id, category_id, title, engagement_type, pricing_unit, price_pkr)
                   values ('22222222-2222-4222-8222-222222222222', (select id from t_cat where slug = 'cleaning'),
                           'Live-in cleaner', 'live_in', 'hourly', 500)$$,
  '23514', null, 'employment must be priced monthly');
select throws_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr)
                   values ('22222222-2222-4222-8222-222222222222', (select id from t_cat where slug = 'cleaning'),
                           'Deep clean', 'per_session', 4000)$$,
  '22023', null, 'cleaning cannot be priced per session (category pricing rules)');
select lives_ok($$insert into public.provider_services (provider_id, category_id, title, engagement_type, pricing_unit, price_pkr)
                  values ('22222222-2222-4222-8222-222222222222', (select id from t_cat where slug = 'cleaning'),
                          'Live-in housekeeper', 'live_in', 'monthly', 45000)$$,
  'live-in employment priced monthly is accepted');
select throws_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr)
                   values ('33333333-3333-4333-8333-333333333333', (select id from t_cat where slug = 'elderly-assistance'), 'Hijacked', 'hourly', 1)$$,
  '42501', null, 'cannot create services for another provider (RLS)');

select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select throws_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr, session_minutes)
                   values ('33333333-3333-4333-8333-333333333333', (select id from t_cat where slug = 'nursing'),
                           'Home nursing visit', 'per_session', 3000, 60)$$,
  'GS002', null, 'a nurse cannot advertise nursing before the registration is verified');
select lives_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr)
                  values ('33333333-3333-4333-8333-333333333333', (select id from t_cat where slug = 'elderly-assistance'),
                          'Elderly companion', 'daily', 2500)$$,
  'a nurse can offer non-restricted elderly assistance');

reset role;
insert into public.professional_credentials (provider_id, credential_type, title, issuing_body, registration_number, document_path, status, reviewed_by, reviewed_at)
values ('33333333-3333-4333-8333-333333333333', 'nursing_registration', 'PNMC (dummy)', 'PNMC', 'DUMMY-1',
        '33333333-3333-4333-8333-333333333333/pnmc.pdf', 'verified', '44444444-4444-4444-8444-444444444444', now());
set local role authenticated;
select throws_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr, session_minutes)
                  values ('33333333-3333-4333-8333-333333333333', (select id from t_cat where slug = 'nursing'),
                          'Home nursing visit', 'per_session', 3000, 60)$$,
  'GS002', null, 'a registration alone is not enough: the nursing qualification must be verified too');
reset role;
insert into public.professional_credentials (provider_id, credential_type, title, institution, qualification_level, issued_on, document_path, status, reviewed_by, reviewed_at)
values ('33333333-3333-4333-8333-333333333333', 'nursing_degree', 'BSc Nursing (dummy)', 'Dummy College', 'bachelors', '2018-01-01',
        '33333333-3333-4333-8333-333333333333/bsn.pdf', 'verified', '44444444-4444-4444-8444-444444444444', now());
set local role authenticated;
select lives_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr, session_minutes)
                  values ('33333333-3333-4333-8333-333333333333', (select id from t_cat where slug = 'nursing'),
                          'Home nursing visit', 'per_session', 3000, 60)$$,
  'after verification the nurse can offer nursing');

-- Unverified provider -------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"55555555-5555-4555-8555-555555555555","role":"authenticated"}', true);
select throws_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr)
                   values ('55555555-5555-4555-8555-555555555555', (select id from t_cat where slug = 'cooking'), 'Cook', 'hourly', 800)$$,
  'GS002', null, 'identity-unverified providers cannot activate services');
select lives_ok($$insert into public.provider_services (provider_id, category_id, title, pricing_unit, price_pkr, is_active)
                  values ('55555555-5555-4555-8555-555555555555', (select id from t_cat where slug = 'cooking'), 'Cook', 'hourly', 800, false)$$,
  'they can prepare an inactive draft');

-- Public visibility -------------------------------------------------------------
set local role anon;
select is((select count(*)::int from public.provider_services), 4, 'anon sees exactly the gated, active services');
reset role;
update public.professional_credentials set status = 'rejected', review_note = 'Expired (dummy)'
  where provider_id = '33333333-3333-4333-8333-333333333333';
set local role anon;
select is((select count(*)::int from public.provider_services ps join t_cat c on c.id = ps.category_id where c.slug = 'nursing'), 0,
  'revoking the credential immediately hides the nursing service');
reset role;

-- Availability ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select lives_ok($$insert into public.availability (provider_id, weekday, start_time, end_time)
                  values ('22222222-2222-4222-8222-222222222222', 1, '09:00', '13:00')$$, 'provider adds a weekly window');
select throws_ok($$insert into public.availability (provider_id, weekday, start_time, end_time)
                   values ('22222222-2222-4222-8222-222222222222', 1, '12:00', '15:00')$$,
  '23P01', null, 'overlapping weekly windows are rejected by the database');
select lives_ok($$insert into public.time_off (provider_id, starts_at, ends_at, reason)
                  values ('22222222-2222-4222-8222-222222222222', now() + interval '10 days', now() + interval '12 days', 'Family wedding')$$,
  'provider adds time off');
select throws_ok($$insert into public.time_off (provider_id, starts_at, ends_at)
                   values ('22222222-2222-4222-8222-222222222222', now() + interval '11 days', now() + interval '13 days')$$,
  '23P01', null, 'overlapping time off is rejected');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$insert into public.availability (provider_id, weekday, start_time, end_time)
                   values ('11111111-1111-4111-8111-111111111111', 2, '09:00', '10:00')$$,
  '42501', null, 'customers cannot publish availability');
select is((select count(*)::int from public.time_off), 0, 'time-off reasons are private to the provider');

-- Favourites -------------------------------------------------------------------------
select lives_ok($$insert into public.favourites (user_id, provider_id) values
                  ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222')$$,
  'customer can favourite a public provider');
select throws_ok($$insert into public.favourites (user_id, provider_id) values
                   ('11111111-1111-4111-8111-111111111111', '55555555-5555-4555-8555-555555555555')$$,
  '42501', null, 'cannot favourite a provider who is not public');

select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is((select count(*)::int from public.favourites), 0, 'favourites are private to their owner');

set local role anon;
select is((select count(*)::int from public.availability), 1, 'anon can see public providers'' weekly availability');
reset role;

select * from finish();
rollback;
