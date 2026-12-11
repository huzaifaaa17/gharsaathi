-- pgTAP tests for migration 20: user blocks, verification / report / review
-- notifications, provider replies, review reports and appointment reminders.
begin;
create extension if not exists pgtap with schema extensions;
select plan(47);

-- Fixtures ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'cust@test.local',  '{"display_name":"Cust"}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'help@test.local',  '{"display_name":"Helper","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'other@test.local', '{"display_name":"Other"}', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-8444-444444444444', 'root@test.local',  '{"display_name":"Root"}', 'authenticated', 'authenticated');
insert into public.user_roles (user_id, role) values ('44444444-4444-4444-8444-444444444444', 'admin');

insert into public.cities (slug, name) values ('test-city', 'Test City');
insert into public.areas (city_id, slug, name) select id, 'test-area', 'Test Area' from public.cities where slug = 'test-city';

create function pg_temp.verify(p_uid uuid) returns void language sql as $$
  with a as (
    insert into public.addresses (user_id, address_line, area_id, is_primary)
    values (p_uid, 'House 1, Test Street', (select id from public.areas where slug = 'test-area'), true)
    returning id
  )
  insert into public.identity_verifications (user_id, full_legal_name, cnic_masked, cnic_front_path, cnic_back_path,
    photo_path, residential_address_id, consent_given_at, consent_version, status, submitted_at)
  select p_uid, 'Dummy Person', '00000-*******-0', p_uid || '/f.jpg', p_uid || '/b.jpg', p_uid || '/p.jpg', a.id, now(), 'test', 'verified', now()
  from a;
$$;
select pg_temp.verify('11111111-1111-4111-8111-111111111111');
select pg_temp.verify('22222222-2222-4222-8222-222222222222');
select pg_temp.verify('33333333-3333-4333-8333-333333333333');

update public.provider_profiles set is_listed = true where user_id = '22222222-2222-4222-8222-222222222222';
insert into public.provider_services (id, provider_id, category_id, title, engagement_type, pricing_unit, price_pkr)
select 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', '22222222-2222-4222-8222-222222222222', c.id, 'Cooking and cleaning',
       'live_in', 'monthly', 40000
from public.service_categories c where 'house_helper' = any (c.allowed_roles) and 'live_in' = any (c.allowed_engagements) limit 1;

create function pg_temp.book(p_id uuid, p_status public.booking_status, p_start timestamptz, p_end timestamptz) returns void language sql as $$
  insert into public.bookings (id, customer_id, provider_id, service_id, category_id, engagement_type, pricing_unit,
    unit_price_pkr, quantity, total_price_pkr, starts_at, ends_at, address_id, status, response_due_at)
  select p_id, '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222',
         s.id, s.category_id, 'live_in', 'monthly', 40000, 1, 40000, p_start, p_end,
         (select id from public.addresses where user_id = '11111111-1111-4111-8111-111111111111'), p_status, p_start
  from public.provider_services s where s.id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
$$;
-- A finished agreement (reviewable) and one confirmed to start in 3 hours.
select pg_temp.book('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'completed', now() - interval '40 days', now() - interval '10 days');
select pg_temp.book('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 'confirmed', now() + interval '3 hours', null);

-- Blocking ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
create temp table conv on commit drop as select public.start_conversation('22222222-2222-4222-8222-222222222222') as id;
grant select on conv to authenticated;
select lives_ok($$select public.send_message((select id from conv), 'Hello before block')$$, 'messaging works before a block');

select throws_ok($$select public.block_user('11111111-1111-4111-8111-111111111111')$$, '22023', null, 'cannot block yourself');
select throws_ok($$insert into public.user_blocks (blocker_id, blocked_id) values ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222')$$,
  '42501', null, 'blocks cannot be inserted directly');
select lives_ok($$select public.block_user('22222222-2222-4222-8222-222222222222', 'Rude messages')$$, 'customer blocks the helper');
select lives_ok($$select public.block_user('22222222-2222-4222-8222-222222222222')$$, 'blocking twice is harmless');
select is((select count(*)::int from public.user_blocks), 1, 'blocker sees their block');
select is((select display_name from public.get_my_blocks()), 'Helper', 'block list shows the name');
select is(public.can_contact('22222222-2222-4222-8222-222222222222'), false, 'blocker cannot contact the blocked user');
select throws_ok($$select public.send_message((select id from conv), 'After block')$$, 'GS005', null, 'blocker cannot send in the old conversation');

select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is((select count(*)::int from public.user_blocks), 0, 'the blocked user cannot see who blocked them');
select is((select count(*)::int from public.get_my_blocks()), 0, 'the block list is private to the blocker');
select is(public.can_contact('11111111-1111-4111-8111-111111111111'), false, 'block applies in both directions');
select throws_ok($$select public.send_message((select id from conv), 'Reply')$$, 'GS005', null, 'blocked user cannot send either');
select throws_ok($$select public.unblock_user('11111111-1111-4111-8111-111111111111'); select public.send_message((select id from conv), 'x')$$,
  'GS005', null, 'the blocked user cannot lift the block');

select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select is((select count(*)::int from public.user_blocks), 0, 'strangers cannot see blocks');
select lives_ok($$select public.start_conversation('22222222-2222-4222-8222-222222222222')$$, 'other customers are unaffected');

select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select is((select count(*)::int from public.user_blocks), 1, 'admins can see blocks for safety investigations');

reset role;
select throws_ok($$select pg_temp.book(gen_random_uuid(), 'pending', now() + interval '20 days', now() + interval '50 days')$$,
  'GS005', null, 'no new bookings between blocked users');
delete from public.conversations where customer_id = '33333333-3333-4333-8333-333333333333';
insert into public.conversations (customer_id, provider_id) values ('33333333-3333-4333-8333-333333333333', '22222222-2222-4222-8222-222222222222');
select throws_ok($$delete from public.conversations where customer_id = '11111111-1111-4111-8111-111111111111';
  insert into public.conversations (customer_id, provider_id) values ('11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222')$$,
  'GS005', null, 'no new conversations between blocked users');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select lives_ok($$select public.unblock_user('22222222-2222-4222-8222-222222222222')$$, 'blocker can unblock');
select is(public.can_contact('22222222-2222-4222-8222-222222222222'), true, 'contact is possible again');
select lives_ok($$select public.send_message((select id from conv), 'Hello again')$$, 'messaging works after unblocking');

-- Reviews: duplicates, replies, reports, moderation --------------------------------
select lives_ok($$select public.submit_review('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 5::smallint, 'Very helpful')$$, 'customer reviews a completed booking');
select throws_ok($$select public.submit_review('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 1::smallint, 'Again')$$, '23505', null, 'a booking can only be reviewed once');
select throws_ok($$select public.submit_review('cccccccc-cccc-4ccc-8ccc-cccccccccccc', 4::smallint, 'Too early')$$, '55000', null, 'only completed bookings can be reviewed');
create temp table rev on commit drop as select id from public.reviews where booking_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
grant select on rev to authenticated;
select throws_ok($$select public.reply_to_review((select id from rev), 'I am the customer')$$, 'P0002', null, 'customers cannot reply as the provider');
select throws_ok($$update public.reviews set provider_reply = 'x'$$, '42501', null, 'replies cannot be written directly');

select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select throws_ok($$select public.reply_to_review((select id from rev), 'My CNIC is 35202-1234567-1')$$, '22023', null, 'replies cannot contain CNIC numbers');
select lives_ok($$select public.reply_to_review((select id from rev), 'Thank you, it was a pleasure.')$$, 'provider replies to the review');

select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","role":"authenticated"}', true);
select is((select provider_reply from public.reviews where id = (select id from rev)), 'Thank you, it was a pleasure.', 'the reply is public');
select throws_ok($$select public.reply_to_review((select id from rev), 'Not mine')$$, 'P0002', null, 'others cannot reply');
select lives_ok($$insert into public.reports (reporter_id, review_id, reason, details)
  values ('33333333-3333-4333-8333-333333333333', (select id from rev), 'inappropriate_content', 'This review looks fake to me.')$$,
  'a visible review can be reported');
select throws_ok($$insert into public.reports (reporter_id, reason, details)
  values ('33333333-3333-4333-8333-333333333333', 'other', 'A report about nothing at all')$$,
  '23514', null, 'a report needs a subject');

select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select lives_ok($$select public.admin_update_report((select id from public.reports where review_id = (select id from rev)), 'in_review', null)$$,
  'admin starts reviewing the report');
select lives_ok($$select public.admin_set_review_hidden((select id from rev), true, 'Breaks review guidelines')$$, 'admin hides the review');

select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select throws_ok($$select public.reply_to_review((select id from rev), 'Edit')$$, '55000', null, 'hidden reviews cannot be replied to');

reset role;
select ok(exists (select 1 from public.notifications where user_id = '11111111-1111-4111-8111-111111111111' and type = 'review.reply'),
  'customer is notified of the reply');
select ok(exists (select 1 from public.notifications where user_id = '44444444-4444-4444-8444-444444444444' and type = 'report.new'),
  'admins are notified of new reports');
select ok(exists (select 1 from public.notifications where user_id = '33333333-3333-4333-8333-333333333333' and type = 'report.updated'),
  'the reporter is notified when the report changes');
select ok(exists (select 1 from public.notifications where user_id = '11111111-1111-4111-8111-111111111111' and type = 'review.hidden'),
  'the reviewer is notified when a review is hidden');

-- Verification notifications --------------------------------------------------------
insert into public.professional_credentials (id, provider_id, credential_type, title, reference_name, reference_phone)
values ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', '22222222-2222-4222-8222-222222222222', 'experience_reference',
        'Previous employer', 'Dummy Ref', '+923001234567');
update public.professional_credentials set status = 'rejected', reviewed_by = '44444444-4444-4444-8444-444444444444',
  reviewed_at = now() where id = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
select ok(exists (select 1 from public.notifications where user_id = '22222222-2222-4222-8222-222222222222' and type = 'credential.rejected'),
  'provider is notified of a qualification decision');

insert into public.police_verifications (provider_id, status, authority, district, reference_number, verified_on, document_path, submitted_at)
values ('22222222-2222-4222-8222-222222222222', 'submitted', 'Test Police (dummy)', 'Test District', 'TEST-123', current_date - 10,
        '22222222-2222-4222-8222-222222222222/police.pdf', now());
update public.police_verifications set status = 'completed', reviewed_by = '44444444-4444-4444-8444-444444444444', reviewed_at = now(),
  verified_on = current_date, expires_on = current_date + 365, confirmation_method = 'Checked with authority (dummy)'
where provider_id = '22222222-2222-4222-8222-222222222222';
select ok(exists (select 1 from public.notifications where user_id = '22222222-2222-4222-8222-222222222222' and type = 'police.completed'),
  'provider is notified of a police verification decision');

-- Appointment reminders ---------------------------------------------------------------
select is(public.send_booking_reminders(), 1, 'one booking is due for a reminder');
select is(public.send_booking_reminders(), 0, 'reminders are sent only once');
select is((select count(*)::int from public.notifications where type = 'booking.reminder'), 2, 'both customer and provider are reminded');
update public.bookings set starts_at = now() + interval '5 hours' where id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
select is((select reminder_sent_at from public.bookings where id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'), null, 'rescheduling re-arms the reminder');

set local role authenticated;
select throws_ok($$select public.send_booking_reminders()$$, '42501', null, 'clients cannot trigger reminders');

select * from finish();
rollback;
