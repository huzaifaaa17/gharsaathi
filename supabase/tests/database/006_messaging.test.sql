-- pgTAP tests for migration 6: conversations, messages, read receipts,
-- unread counts, notifications, realtime publication.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

-- Fixtures ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'cust@test.local',  '{"display_name":"Cust"}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'help@test.local',  '{"display_name":"Helper","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-8444-444444444444', 'root@test.local',  '{"display_name":"Root"}', 'authenticated', 'authenticated'),
  ('66666666-6666-4666-8666-666666666666', 'unver@test.local', '{"display_name":"Unverified"}', 'authenticated', 'authenticated'),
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
select pg_temp.make_verified(u) from unnest(array[
  '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '77777777-7777-4777-8777-777777777777'
]::uuid[]) u;
update public.provider_profiles set is_listed = true where user_id = '22222222-2222-4222-8222-222222222222';

select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'messages'),
  'messages are published to Realtime');

-- Starting conversations ------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"66666666-6666-4666-8666-666666666666","role":"authenticated"}', true);
select lives_ok($$select public.start_conversation('22222222-2222-4222-8222-222222222222')$$,
  'unverified customers may message public providers (migration 18)');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select lives_ok($$select public.start_conversation('22222222-2222-4222-8222-222222222222')$$, 'verified customer opens a chat');
select is(public.start_conversation('22222222-2222-4222-8222-222222222222'),
  (select id from public.conversations where customer_id = '11111111-1111-4111-8111-111111111111'),
  'opening again returns the same conversation');
select throws_ok($$select public.start_conversation('77777777-7777-4777-8777-777777777777')$$,
  '42501', null, 'cannot open a chat with a non-provider stranger');

select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select throws_ok($$select public.start_conversation('77777777-7777-4777-8777-777777777777')$$,
  '42501', null, 'providers cannot cold-message customers without a booking');

reset role;
create temp table t as select id as conv from public.conversations where customer_id = '11111111-1111-4111-8111-111111111111';
grant select on t to authenticated;
set local role authenticated;

-- Sending ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select lives_ok($$insert into public.messages (conversation_id, sender_id, body)
                  values ((select conv from t), '11111111-1111-4111-8111-111111111111', 'Assalam o Alaikum, are you free on Monday?')$$,
  'participant can send a message');
select throws_ok($$insert into public.messages (conversation_id, sender_id, body)
                   values ((select conv from t), '22222222-2222-4222-8222-222222222222', 'spoofed')$$,
  '42501', null, 'cannot send as someone else');
select throws_ok($$insert into public.messages (conversation_id, sender_id, body)
                   values ((select conv from t), '11111111-1111-4111-8111-111111111111', '   ')$$,
  '23514', null, 'blank messages are rejected');
select throws_ok($$update public.messages set body = 'edited'$$, '42501', null, 'messages cannot be edited');
select throws_ok($$delete from public.messages$$, '42501', null, 'messages cannot be deleted');
select throws_ok($$update public.conversations set provider_last_read_at = now()$$,
  '42501', null, 'read markers can only change through the RPC');

-- Unread counts and read receipts ----------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is((select unread from public.get_unread_counts()), 1, 'provider has one unread message');
select is((select count(*)::int from public.profiles where id = '11111111-1111-4111-8111-111111111111'), 1,
  'chat participants can see each other''s display profile');
select lives_ok($$select public.mark_conversation_read((select conv from t))$$, 'provider marks the chat read');
select is((select count(*)::int from public.get_unread_counts()), 0, 'no unread messages after reading');
select lives_ok($$insert into public.messages (conversation_id, sender_id, body)
                  values ((select conv from t), '22222222-2222-4222-8222-222222222222', 'Yes, from 10am.')$$,
  'provider replies');

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select ok((select provider_last_read_at is not null from public.conversations), 'customer can see the read receipt');
select is((select count(*)::int from public.messages), 2, 'participants see the full history');

-- Outsiders and admins -----------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}', true);
select is((select count(*)::int from public.messages), 0, 'outsiders cannot read messages');
select throws_ok($$insert into public.messages (conversation_id, sender_id, body)
                   values ((select conv from t), '77777777-7777-4777-8777-777777777777', 'intrusion')$$,
  '42501', null, 'outsiders cannot post into a conversation');

select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select is((select count(*)::int from public.messages), 0, 'admins cannot browse private chats');

-- Notifications ------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$insert into public.notifications (user_id, type, title) values ('11111111-1111-4111-8111-111111111111', 'x', 'x')$$,
  '42501', null, 'clients cannot create notifications');
select throws_ok($$update public.notifications set title = 'changed'$$,
  '42501', null, 'clients can only change read_at on notifications');

select * from finish();
rollback;
