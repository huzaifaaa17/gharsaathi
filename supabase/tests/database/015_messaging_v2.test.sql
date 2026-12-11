-- pgTAP tests for migration 17: attachments, storage policies, CNIC guards,
-- previews, message notifications, rate limit.
begin;
create extension if not exists pgtap with schema extensions;
select plan(34);

-- Fixtures ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'cust@test.local',  '{"display_name":"Cust"}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'help@test.local',  '{"display_name":"Helper","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('77777777-7777-4777-8777-777777777777', 'other@test.local', '{"display_name":"Other"}', 'authenticated', 'authenticated');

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

insert into public.conversations (id, customer_id, provider_id)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222');

-- Uploaded files (as the storage service would record them).
create function pg_temp.upload(p_name text, p_owner uuid, p_mime text, p_size int) returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner, metadata)
  values ('chat-attachments', p_name, p_owner, jsonb_build_object('mimetype', p_mime, 'size', p_size));
$$;
select pg_temp.upload('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/photo0001.jpg',
  '11111111-1111-4111-8111-111111111111', 'image/jpeg', 2048);
select pg_temp.upload('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/report001.pdf',
  '11111111-1111-4111-8111-111111111111', 'application/pdf', 4096);
select pg_temp.upload('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/script001.pdf',
  '11111111-1111-4111-8111-111111111111', 'text/html', 100);
select pg_temp.upload('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/idcard001.jpg',
  '11111111-1111-4111-8111-111111111111', 'image/jpeg', 2048);
select pg_temp.upload('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/22222222-2222-4222-8222-222222222222/helper001.jpg',
  '22222222-2222-4222-8222-222222222222', 'image/jpeg', 2048);

-- Schema ------------------------------------------------------------------------------
select ok((select not public from storage.buckets where id = 'chat-attachments'), 'chat bucket is private');
select is((select file_size_limit from storage.buckets where id = 'chat-attachments'), 10485760::bigint, 'chat files are limited to 10 MB');
select ok((select relrowsecurity from pg_class where oid = 'public.message_attachments'::regclass), 'attachments table has RLS');

-- Storage policies --------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select lives_ok($$insert into storage.objects (bucket_id, name, owner) values ('chat-attachments',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/newfile01.png', '11111111-1111-4111-8111-111111111111')$$,
  'participant uploads into their own folder');
select throws_ok($$insert into storage.objects (bucket_id, name, owner) values ('chat-attachments',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/22222222-2222-4222-8222-222222222222/spoofed01.png', '11111111-1111-4111-8111-111111111111')$$,
  '42501', null, 'cannot upload into the other participant''s folder');
select throws_ok($$insert into storage.objects (bucket_id, name, owner) values ('chat-attachments',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/../../x.png', '11111111-1111-4111-8111-111111111111')$$,
  '42501', null, 'malformed paths are refused');
select is((select count(*)::int from storage.objects where bucket_id = 'chat-attachments'), 6, 'participant sees the conversation''s files');

select set_config('request.jwt.claims', '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}', true);
select throws_ok($$insert into storage.objects (bucket_id, name, owner) values ('chat-attachments',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/77777777-7777-4777-8777-777777777777/intrude01.png', '77777777-7777-4777-8777-777777777777')$$,
  '42501', null, 'outsiders cannot upload into a conversation');
select is((select count(*)::int from storage.objects where bucket_id = 'chat-attachments'), 0, 'outsiders cannot see chat files');

-- send_message -----------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select lives_ok($$select public.send_message('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Here is the room photo and the doctor''s note',
  '[{"path":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/photo0001.jpg","name":"room.jpg"},
    {"path":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/report001.pdf","name":"prescription.pdf"}]')$$,
  'participant sends a message with two attachments');
select is((select attachment_count from public.messages order by id desc limit 1), 2::smallint, 'attachment count is stored');
select is((select count(*)::int from public.message_attachments), 2, 'attachments are recorded');
select is((select mime_type from public.message_attachments where file_name = 'prescription.pdf'), 'application/pdf',
  'mime type comes from storage, not the client');

select throws_ok($$select public.send_message('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'again',
  '[{"path":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/photo0001.jpg","name":"room.jpg"}]')$$,
  '23505', null, 'a file cannot be attached twice');
select throws_ok($$select public.send_message('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '',
  '[{"path":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/script001.pdf","name":"x.pdf"}]')$$,
  '22023', null, 'disallowed file types are refused even with a .pdf name');
select throws_ok($$select public.send_message('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '',
  '[{"path":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/idcard001.jpg","name":"My CNIC front.jpg"}]')$$,
  '22023', 'Identity documents (CNIC) cannot be shared in chat.', 'files named like a CNIC are refused');
select throws_ok($$select public.send_message('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '',
  '[{"path":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/idcard001.jpg","name":"3520212345671.jpg"}]')$$,
  '22023', 'Identity documents (CNIC) cannot be shared in chat.', 'files named with a CNIC number are refused');
select throws_ok($$select public.send_message('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '',
  '[{"path":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/22222222-2222-4222-8222-222222222222/helper001.jpg","name":"a.jpg"}]')$$,
  '42501', null, 'cannot attach another person''s upload');
select throws_ok($$select public.send_message('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '',
  '[{"path":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/missing01.jpg","name":"a.jpg"}]')$$,
  '22023', null, 'cannot attach a file that was never uploaded');
select throws_ok($$select public.send_message('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '   ', '[]')$$,
  '22023', null, 'empty messages are refused');
select throws_ok($$select public.send_message('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'My CNIC is 35202-1234567-1', '[]')$$,
  '22023', 'For your safety, CNIC numbers cannot be shared in chat.', 'CNIC numbers in text are refused');
select throws_ok($$insert into public.messages (conversation_id, sender_id, body)
  values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', '11111111-1111-4111-8111-111111111111', 'cnic 3520212345671')$$,
  '22023', null, 'the CNIC guard also covers direct inserts');
select lives_ok($$select public.send_message('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'Call me on 0300-1234567', '[]')$$,
  'phone numbers are not mistaken for CNIC numbers');

-- Deleting uploads
-- (The Storage API sets this flag; RLS still decides which rows may be deleted.)
select set_config('storage.allow_delete_query', 'true', true);
select lives_ok($$delete from storage.objects where bucket_id = 'chat-attachments'
  and name = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/11111111-1111-4111-8111-111111111111/newfile01.png'$$, 'uploader can delete an unsent file');
select ok(not exists (select 1 from storage.objects where name like '%newfile01.png'), 'unsent file is gone');
delete from storage.objects where bucket_id = 'chat-attachments' and name like '%photo0001.jpg';
select ok(exists (select 1 from storage.objects where name like '%photo0001.jpg'), 'sent attachments cannot be deleted');

-- Previews and notifications ------------------------------------------------------------
select is((select last_message_preview from public.conversations), 'Call me on 0300-1234567', 'conversation shows the last message preview');

select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select is((select count(*)::int from public.notifications where type = 'message.new'), 1,
  'recipient has ONE message notification per conversation');
select is((select (data ->> 'count')::int from public.notifications where type = 'message.new'), 2,
  'the notification counts unread messages');
select is((select count(*)::int from public.message_attachments), 2, 'the other participant can see attachments');
select lives_ok($$select public.mark_conversation_read('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')$$, 'recipient reads the chat');
select ok((select read_at is not null from public.notifications where type = 'message.new'), 'reading clears the notification');

select set_config('request.jwt.claims', '{"sub":"77777777-7777-4777-8777-777777777777","role":"authenticated"}', true);
select is((select count(*)::int from public.message_attachments), 0, 'outsiders cannot see attachment records');
select throws_ok($$select public.send_message('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'hello', '[]')$$,
  '42501', null, 'outsiders cannot send through the RPC');

select * from finish();
rollback;
