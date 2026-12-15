-- pgTAP tests for migration 22: a user deletes their own account.
begin;
create extension if not exists pgtap with schema extensions;
select plan(43);

-- Fixtures ---------------------------------------------------------------------
-- D: customer AND house helper who will delete the account. C: a customer.
-- X: someone D blocked. R: admin.
insert into auth.users (id, email, raw_user_meta_data, aud, role, encrypted_password) values
  ('d0000000-0000-4000-8000-000000000001', 'leaver@test.local', '{"display_name":"Leaver"}', 'authenticated', 'authenticated', 'hash'),
  ('c0000000-0000-4000-8000-0000000000c1', 'cust@test.local',   '{"display_name":"Cust"}',   'authenticated', 'authenticated', 'hash'),
  ('e0000000-0000-4000-8000-0000000000e1', 'x@test.local',      '{"display_name":"Xavier"}', 'authenticated', 'authenticated', 'hash'),
  ('a0000000-0000-4000-8000-0000000000a1', 'root@test.local',   '{"display_name":"Root"}',   'authenticated', 'authenticated', 'hash');
insert into public.user_roles (user_id, role) values
  ('d0000000-0000-4000-8000-000000000001', 'house_helper'),
  ('a0000000-0000-4000-8000-0000000000a1', 'admin');
insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
values ('d0000000-0000-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
        '{"sub":"d0000000-0000-4000-8000-000000000001","email":"leaver@test.local"}', 'email', now(), now(), now());

insert into public.cities (slug, name) values ('del-city', 'Del City');
insert into public.areas (city_id, slug, name) select id, 'del-area', 'Del Area' from public.cities where slug = 'del-city';

create function pg_temp.verify(p_uid uuid) returns void language sql as $$
  with a as (
    insert into public.addresses (user_id, address_line, area_id, is_primary)
    values (p_uid, 'House 1, Test Street', (select id from public.areas where slug = 'del-area'), true)
    returning id
  )
  insert into public.identity_verifications (user_id, full_legal_name, cnic_masked, cnic_front_path, cnic_back_path,
    photo_path, residential_address_id, consent_given_at, consent_version, status, submitted_at)
  select p_uid, 'Dummy Person', '00000-*******-0', p_uid || '/f.jpg', p_uid || '/b.jpg', p_uid || '/p.jpg', a.id, now(), 'test', 'verified', now()
  from a;
$$;
select pg_temp.verify('d0000000-0000-4000-8000-000000000001');
select pg_temp.verify('c0000000-0000-4000-8000-0000000000c1');
-- Stored CNIC (dummy, encrypted form only).
insert into private.identity_cnic (user_id, cnic_ciphertext, cnic_hmac)
values ('d0000000-0000-4000-8000-000000000001', '\x00'::bytea, 'dummy-hmac-leaver');
-- A second, unused address of D.
insert into public.addresses (user_id, address_line, area_id, label)
values ('d0000000-0000-4000-8000-000000000001', 'Flat 9, Other Road', (select id from public.areas where slug = 'del-area'), 'Work');

update public.profiles set avatar_path = 'd0000000-0000-4000-8000-000000000001/me.jpg' where id = 'd0000000-0000-4000-8000-000000000001';
update public.user_private set phone = '+923001234567' where user_id = 'd0000000-0000-4000-8000-000000000001';
update public.provider_profiles set is_listed = true, bio = 'I cook and clean.', headline = 'Experienced cook'
 where user_id = 'd0000000-0000-4000-8000-000000000001';
insert into public.provider_services (id, provider_id, category_id, title, engagement_type, pricing_unit, price_pkr)
values ('d0000000-5555-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001',
        (select id from public.service_categories where slug = 'cooking'), 'Home cooking', 'one_time', 'hourly', 800);
insert into public.availability (provider_id, weekday, start_time, end_time)
values ('d0000000-0000-4000-8000-000000000001', 1, '09:00', '17:00');

-- C is also a house helper, so D (as a customer) can have hired C: that old
-- booking keeps D's primary address, which must be anonymised, not deleted.
insert into public.user_roles (user_id, role) values ('c0000000-0000-4000-8000-0000000000c1', 'house_helper');
update public.provider_profiles set is_listed = true where user_id = 'c0000000-0000-4000-8000-0000000000c1';
insert into public.provider_services (id, provider_id, category_id, title, engagement_type, pricing_unit, price_pkr)
values ('c0000000-5555-4000-8000-0000000000c1', 'c0000000-0000-4000-8000-0000000000c1',
        (select id from public.service_categories where slug = 'cleaning'), 'Cleaning', 'one_time', 'hourly', 700);

create function pg_temp.book(p_id uuid, p_customer uuid, p_provider uuid, p_service uuid, p_status public.booking_status, p_start timestamptz)
returns void language sql as $$
  insert into public.bookings (id, customer_id, provider_id, service_id, category_id, engagement_type, pricing_unit,
    unit_price_pkr, quantity, total_price_pkr, starts_at, ends_at, address_id, status, response_due_at)
  select p_id, p_customer, p_provider, s.id, s.category_id, 'one_time', 'hourly', 800, 2, 1600, p_start, p_start + interval '2 hours',
         (select id from public.addresses where user_id = p_customer and is_primary), p_status, p_start
  from public.provider_services s where s.id = p_service;
$$;
-- C hired D (reviewed); D hired C (uses D's primary address).
select pg_temp.book('b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000c1',
  'd0000000-0000-4000-8000-000000000001', 'd0000000-5555-4000-8000-000000000001', 'completed', now() - interval '10 days');
select pg_temp.book('b0000000-0000-4000-8000-000000000002', 'd0000000-0000-4000-8000-000000000001',
  'c0000000-0000-4000-8000-0000000000c1', 'c0000000-5555-4000-8000-0000000000c1', 'completed', now() - interval '8 days');
select pg_temp.book('b0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-0000000000c1',
  'd0000000-0000-4000-8000-000000000001', 'd0000000-5555-4000-8000-000000000001', 'pending', now() + interval '3 days');
insert into public.reviews (booking_id, customer_id, provider_id, rating, comment)
values ('b0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-0000000000c1',
        'd0000000-0000-4000-8000-000000000001', 4, 'Good cooking, arrived on time.');

insert into public.favourites (user_id, provider_id) values ('c0000000-0000-4000-8000-0000000000c1', 'd0000000-0000-4000-8000-000000000001');
insert into public.user_blocks (blocker_id, blocked_id) values ('d0000000-0000-4000-8000-000000000001', 'e0000000-0000-4000-8000-0000000000e1');
insert into public.notifications (user_id, type, title) values ('d0000000-0000-4000-8000-000000000001', 'test', 'Hello');
insert into public.reports (reporter_id, reported_user_id, reason, details)
values ('c0000000-0000-4000-8000-0000000000c1', 'd0000000-0000-4000-8000-000000000001', 'other', 'Test report about this account.');

-- A conversation C <-> D with one message.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
create temp table conv on commit drop as select public.start_conversation('d0000000-0000-4000-8000-000000000001') as id;
grant select on conv to authenticated;
select public.send_message((select id from conv), 'Hello, are you free next week?');
reset role;

-- D's files: identity document, avatar, an unsent chat file; plus somebody else's file.
insert into storage.objects (bucket_id, name, owner_id) values
  ('identity-documents', 'd0000000-0000-4000-8000-000000000001/f.jpg', 'd0000000-0000-4000-8000-000000000001'),
  ('avatars',            'd0000000-0000-4000-8000-000000000001/me.jpg', 'd0000000-0000-4000-8000-000000000001'),
  ('chat-attachments',   (select id from conv) || '/d0000000-0000-4000-8000-000000000001/draft.jpg', 'd0000000-0000-4000-8000-000000000001'),
  ('identity-documents', 'c0000000-0000-4000-8000-0000000000c1/f.jpg', 'c0000000-0000-4000-8000-0000000000c1');

-- Permissions and confirmation --------------------------------------------------
set local role anon;
select throws_ok($$select * from public.delete_my_account('DELETE')$$, '42501', null, 'anonymous visitors cannot call it');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select * from public.delete_my_account('delete')$$, '22023', 'Type DELETE to confirm.', 'the exact word DELETE is required');
select throws_ok($$select * from public.delete_my_account(null)$$, '22023', 'Type DELETE to confirm.', 'a missing confirmation is refused');

-- Unfinished work blocks it ------------------------------------------------------
select throws_ok($$select * from public.delete_my_account('DELETE')$$, '55000',
  'Finish or cancel your pending and confirmed bookings first.', 'a pending booking blocks deletion');
reset role;
update public.bookings set status = 'expired' where id = 'b0000000-0000-4000-8000-000000000003';
insert into public.job_posts (id, customer_id, title, category_ids, engagement_type, monthly_salary_pkr, city_id,
  area_name, working_days, accommodation_provided, start_date, responsibilities)
select 'd0000000-7777-4000-8000-000000000001', 'd0000000-0000-4000-8000-000000000001', 'Live-in cleaner',
       array[(select id from public.service_categories where slug = 'cleaning')]::smallint[], 'live_in', 40000,
       (select id from public.cities where slug = 'del-city'), 'Town', array[1, 2]::smallint[], true,
       current_date + 30, 'Cleaning for a family of four, every day.';
set local role authenticated;
select throws_ok($$select * from public.delete_my_account('DELETE')$$, '55000', 'Close your open job posts first.', 'an open job post blocks deletion');
reset role;
update public.job_posts set status = 'closed' where id = 'd0000000-7777-4000-8000-000000000001';
insert into public.job_posts (id, customer_id, title, category_ids, engagement_type, monthly_salary_pkr, city_id,
  area_name, working_days, accommodation_provided, start_date, responsibilities)
select 'c0000000-7777-4000-8000-0000000000c1', 'c0000000-0000-4000-8000-0000000000c1', 'Live-in cook',
       array[(select id from public.service_categories where slug = 'cooking')]::smallint[], 'live_in', 40000,
       (select id from public.cities where slug = 'del-city'), 'Town', array[1, 2]::smallint[], true,
       current_date + 30, 'Cooking for a family of four, every day.';
insert into public.job_applications (id, job_id, worker_id, status)
values ('d0000000-8888-4000-8000-000000000001', 'c0000000-7777-4000-8000-0000000000c1', 'd0000000-0000-4000-8000-000000000001', 'applied');
set local role authenticated;
select throws_ok($$select * from public.delete_my_account('DELETE')$$, '55000', 'Withdraw your active job applications first.', 'an active job application blocks deletion');
reset role;
update public.job_applications set status = 'withdrawn' where id = 'd0000000-8888-4000-8000-000000000001';

-- Admins cannot delete themselves --------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
select throws_ok($$select * from public.delete_my_account('DELETE')$$, '42501', null, 'an admin account cannot be deleted here');

-- Deletion -------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
create temp table gone on commit drop as select * from public.delete_my_account('DELETE');
reset role;
select results_eq($$select bucket_id, path from gone order by 1, 2$$,
  $$values ('avatars'::text, 'd0000000-0000-4000-8000-000000000001/me.jpg'::text),
           ('chat-attachments', (select id from conv) || '/d0000000-0000-4000-8000-000000000001/draft.jpg'),
           ('identity-documents', 'd0000000-0000-4000-8000-000000000001/f.jpg')$$,
  'returns exactly the user''s own files for removal (not other people''s)');

-- Erased
select is((select display_name from public.profiles where id = 'd0000000-0000-4000-8000-000000000001'), 'Deleted user', 'the name becomes "Deleted user"');
select ok((select deleted_at is not null and avatar_path is null from public.profiles where id = 'd0000000-0000-4000-8000-000000000001'), 'marked deleted, photo removed');
select is((select count(*)::int from public.user_roles where user_id = 'd0000000-0000-4000-8000-000000000001'), 0, 'all roles removed');
select is((select count(*)::int from public.identity_verifications where user_id = 'd0000000-0000-4000-8000-000000000001'), 0, 'identity verification erased');
select is((select count(*)::int from private.identity_cnic where user_id = 'd0000000-0000-4000-8000-000000000001'), 0, 'CNIC number erased');
select is((select count(*)::int from public.user_private where user_id = 'd0000000-0000-4000-8000-000000000001'), 0, 'phone and legal name erased');
select is((select count(*)::int from public.seeker_profiles where user_id = 'd0000000-0000-4000-8000-000000000001'), 0, 'household details erased');
select results_eq($$select label, address_line from public.addresses where user_id = 'd0000000-0000-4000-8000-000000000001'$$,
  $$values ('Removed'::text, 'Address removed'::text)$$, 'the unused address is deleted; the one a past booking uses is anonymised');
select ok((select not is_listed and bio is null and headline = '' from public.provider_profiles where user_id = 'd0000000-0000-4000-8000-000000000001'), 'listing hidden, bio erased');
select is((select is_active from public.provider_services where id = 'd0000000-5555-4000-8000-000000000001'), false, 'services switched off');
select is((select count(*)::int from public.availability where provider_id = 'd0000000-0000-4000-8000-000000000001'), 0, 'weekly hours erased');
select is((select count(*)::int from public.favourites where provider_id = 'd0000000-0000-4000-8000-000000000001'), 0, 'removed from other people''s favourites');
select is((select count(*)::int from public.user_blocks where blocker_id = 'd0000000-0000-4000-8000-000000000001'), 0, 'block list erased');
select is((select count(*)::int from public.notifications where user_id = 'd0000000-0000-4000-8000-000000000001'), 0, 'notifications erased');
select is(private.is_provider_public('d0000000-0000-4000-8000-000000000001'), false, 'no longer visible as a provider');

-- Login closed
select ok((select email = 'd0000000-0000-4000-8000-000000000001@deleted.invalid' and encrypted_password = '' and phone is null
                  and banned_until = 'infinity' and raw_user_meta_data = '{}'::jsonb and deleted_at is not null
           from auth.users where id = 'd0000000-0000-4000-8000-000000000001'), 'email replaced, password removed, account banned');
select is((select count(*)::int from auth.identities where user_id = 'd0000000-0000-4000-8000-000000000001'), 0, 'sign-in identities removed');
select lives_ok($$insert into auth.users (id, email, aud, role) values ('d0000000-0000-4000-8000-000000000002', 'leaver@test.local', 'authenticated', 'authenticated')$$,
  'the same email can sign up again as a new account');
select results_eq($$select roles::text from public.account_deletions where user_id = 'd0000000-0000-4000-8000-000000000001'$$,
  $$values ('{customer,house_helper}'::text)$$, 'a deletion record without personal data is kept');

-- Kept for other people
select is((select count(*)::int from public.bookings where 'd0000000-0000-4000-8000-000000000001' in (customer_id, provider_id)), 3, 'bookings are kept');
select is((select count(*)::int from public.reviews where provider_id = 'd0000000-0000-4000-8000-000000000001'), 1, 'the review is kept');
select is((select count(*)::int from public.messages where conversation_id = (select id from conv)), 1, 'the chat history is kept');
select is((select count(*)::int from public.reports where reported_user_id = 'd0000000-0000-4000-8000-000000000001'), 1, 'reports about the account are kept');
select is((select status::text from public.job_applications where id = 'd0000000-8888-4000-8000-000000000001'), 'withdrawn', 'job history is kept');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
select is((select display_name from public.profiles where id = 'd0000000-0000-4000-8000-000000000001'), 'Deleted user', 'the other person sees "Deleted user"');
select is((select count(*)::int from public.bookings where provider_id = 'd0000000-0000-4000-8000-000000000001'), 2, 'the customer still sees their bookings with the deleted provider');
select is((select count(*)::int from public.messages where conversation_id = (select id from conv)), 1, 'the customer still sees the chat');
select is(public.can_contact('d0000000-0000-4000-8000-000000000001'), false, 'a deleted account cannot be contacted');
select throws_ok($$select public.send_message((select id from conv), 'Are you there?')$$, 'GS005', null, 'no new messages to a deleted account');
select throws_ok($$select public.start_conversation('d0000000-0000-4000-8000-000000000001')$$, null, null, 'no new conversation with a deleted account');
select is((select count(*)::int from public.account_deletions), 0, 'ordinary users cannot see deletion records');
select throws_ok($$insert into public.account_deletions (user_id) values ('c0000000-0000-4000-8000-0000000000c1')$$, '42501', null, 'deletion records cannot be forged');

select set_config('request.jwt.claims', '{"sub":"a0000000-0000-4000-8000-0000000000a1","role":"authenticated"}', true);
select is((select count(*)::int from public.account_deletions), 1, 'admins can see deletion records');

-- A second call does nothing
select set_config('request.jwt.claims', '{"sub":"d0000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select * from public.delete_my_account('DELETE')$$, '22023', 'This account has already been deleted.', 'cannot delete twice');

-- Blocks between other people still work as before
select set_config('request.jwt.claims', '{"sub":"c0000000-0000-4000-8000-0000000000c1","role":"authenticated"}', true);
select is(public.can_contact('e0000000-0000-4000-8000-0000000000e1'), true, 'unrelated people can still contact each other');

select * from finish();
rollback;
