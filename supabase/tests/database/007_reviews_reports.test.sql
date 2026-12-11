-- pgTAP tests for migration 7: reviews, ratings, reports, admin stats.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

-- Fixtures ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'cust@test.local',  '{"display_name":"Cust"}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'help@test.local',  '{"display_name":"Helper","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-8444-444444444444', 'root@test.local',  '{"display_name":"Root"}', 'authenticated', 'authenticated'),
  ('77777777-7777-4777-8777-777777777777', 'other@test.local', '{"display_name":"Other"}', 'authenticated', 'authenticated');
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
update public.provider_profiles set is_listed = true where user_id = '22222222-2222-4222-8222-222222222222';

-- Two historical bookings written directly (as the test superuser).
insert into public.bookings (id, customer_id, provider_id, category_id, engagement_type, pricing_unit, unit_price_pkr,
  quantity, total_price_pkr, starts_at, ends_at, address_id, area_id, status, completed_at)
select b.id, '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222',
  (select id from public.service_categories where slug = 'cooking'), 'one_time', 'hourly', 1000, 2, 2000,
  now() - b.ago, now() - b.ago + interval '2 hours',
  (select id from public.addresses where user_id = '11111111-1111-4111-8111-111111111111'),
  (select id from public.areas where slug = 'test-area'), b.status, case when b.status = 'completed' then now() end
from (values
  ('aaaaaaaa-0000-4000-8000-000000000001'::uuid, interval '3 days', 'completed'::public.booking_status),
  ('aaaaaaaa-0000-4000-8000-000000000002'::uuid, interval '1 day',  'confirmed'::public.booking_status)
) as b(id, ago, status);

insert into public.conversations (id, customer_id, provider_id)
  values ('cccccccc-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222');
insert into public.messages (conversation_id, sender_id, body) values
  ('cccccccc-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'Offensive message (dummy)'),
  ('cccccccc-0000-4000-8000-000000000001', '22222222-2222-4222-8222-222222222222', 'Normal message');

-- Reviews ----------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$select public.submit_review('aaaaaaaa-0000-4000-8000-000000000002', 5::smallint)$$,
  '55000', null, 'only completed bookings can be reviewed');
select lives_ok($$select public.submit_review('aaaaaaaa-0000-4000-8000-000000000001', 4::smallint, 'Good food, on time')$$,
  'customer reviews a completed booking');
select throws_ok($$select public.submit_review('aaaaaaaa-0000-4000-8000-000000000001', 1::smallint)$$,
  '23505', null, 'one review per booking');
select throws_ok($$update public.reviews set rating = 5$$, '42501', null, 'reviews cannot be edited directly');

select set_config('request.jwt.claims', '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}', true);
select throws_ok($$select public.submit_review('aaaaaaaa-0000-4000-8000-000000000001', 1::smallint)$$,
  '42501', null, 'only the customer of the booking can review it');

reset role;
select results_eq($$select rating_avg, rating_count from public.provider_profiles where user_id = '22222222-2222-4222-8222-222222222222'$$,
  $$values (4.00::numeric(3,2), 1)$$, 'provider rating is maintained by the database');
set local role anon;
select is((select count(*)::int from public.reviews), 1, 'visible reviews are public');
reset role;

-- Reports ------------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}', true);
select lives_ok($$insert into public.reports (reporter_id, reported_user_id, reason, details)
                  values ('77777777-7777-4777-8777-777777777777', '22222222-2222-4222-8222-222222222222', 'fake_profile', 'Profile photo looks fake (dummy)')$$,
  'any user can report a user');
select throws_ok($$insert into public.reports (reporter_id, booking_id, reason, details)
                   values ('77777777-7777-4777-8777-777777777777', 'aaaaaaaa-0000-4000-8000-000000000001', 'no_show', 'Not my booking at all')$$,
  '42501', null, 'cannot report a booking you were not part of');
select throws_ok($$insert into public.reports (reporter_id, reported_user_id, reason, details, status)
                   values ('77777777-7777-4777-8777-777777777777', '22222222-2222-4222-8222-222222222222', 'other', 'Trying to self-resolve', 'resolved')$$,
  '42501', null, 'reporters cannot set the report status');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select lives_ok($$insert into public.reports (reporter_id, reported_user_id, message_id, reason, details)
                  values ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222',
                          (select min(id) from public.messages), 'harassment', 'This message was abusive (dummy)')$$,
  'a participant can report a message');
select is((select count(*)::int from public.reports), 1, 'reporters see only their own reports');

-- Admin --------------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select is((select count(*)::int from public.reports), 2, 'admins see all reports');
select is((select body from public.messages), 'Offensive message (dummy)',
  'admins can read a reported message, and only that one');
select throws_ok($$select public.admin_update_report((select id from public.reports where reason = 'harassment'), 'resolved', null)$$,
  '22023', null, 'closing a report needs a note');
select lives_ok($$select public.admin_update_report((select id from public.reports where reason = 'harassment'), 'resolved', 'Warned the provider (dummy)')$$,
  'admin resolves a report');
select lives_ok($$select public.admin_set_review_hidden((select id from public.reviews), true, 'Contains personal data (dummy)')$$,
  'admin hides a review');
select is((select count(*)::int from public.admin_audit_logs where action in ('report.update', 'review.hide')), 2,
  'moderation actions are audited');
select ok(public.admin_platform_stats() ? 'open_reports', 'admin can load platform statistics');

reset role;
select is((select rating_count from public.provider_profiles where user_id = '22222222-2222-4222-8222-222222222222'), 0,
  'hidden reviews no longer count towards the rating');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$select public.admin_platform_stats()$$, '42501', null, 'non-admins cannot load platform statistics');

select * from finish();
rollback;
