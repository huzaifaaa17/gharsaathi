-- pgTAP tests for migration 23: timed suspension, visible status, admin deletion.
begin;
create extension if not exists pgtap with schema extensions;
select plan(56);

-- Fixtures ---------------------------------------------------------------------
-- S: listed house helper to suspend. V: customer who booked S and D.
-- D: house helper + customer that an admin deletes. W: another house helper.
-- A: admin. B: second admin.
insert into auth.users (id, email, raw_user_meta_data, aud, role, encrypted_password) values
  ('51000000-0000-4000-8000-000000000001', 's@test.local', '{"display_name":"Sana Suspend"}', 'authenticated', 'authenticated', 'hash'),
  ('52000000-0000-4000-8000-000000000001', 'v@test.local', '{"display_name":"Viewer"}',       'authenticated', 'authenticated', 'hash'),
  ('53000000-0000-4000-8000-000000000001', 'd@test.local', '{"display_name":"Dana Delete"}',  'authenticated', 'authenticated', 'hash'),
  ('54000000-0000-4000-8000-000000000001', 'w@test.local', '{"display_name":"Worker"}',       'authenticated', 'authenticated', 'hash'),
  ('5a000000-0000-4000-8000-000000000001', 'a@test.local', '{"display_name":"Admin A"}',      'authenticated', 'authenticated', 'hash'),
  ('5b000000-0000-4000-8000-000000000001', 'b@test.local', '{"display_name":"Admin B"}',      'authenticated', 'authenticated', 'hash');
insert into public.user_roles (user_id, role) values
  ('51000000-0000-4000-8000-000000000001', 'house_helper'),
  ('53000000-0000-4000-8000-000000000001', 'house_helper'),
  ('54000000-0000-4000-8000-000000000001', 'house_helper'),
  ('5a000000-0000-4000-8000-000000000001', 'admin'),
  ('5b000000-0000-4000-8000-000000000001', 'admin');

insert into public.cities (slug, name) values ('sus-city', 'Sus City');
insert into public.areas (city_id, slug, name) select id, 'sus-area', 'Sus Area' from public.cities where slug = 'sus-city';

create function pg_temp.verify(p_uid uuid) returns void language sql as $$
  with a as (
    insert into public.addresses (user_id, address_line, area_id, is_primary)
    values (p_uid, 'House 1, Test Street', (select id from public.areas where slug = 'sus-area'), true)
    returning id
  )
  insert into public.identity_verifications (user_id, full_legal_name, cnic_masked, cnic_front_path, cnic_back_path,
    photo_path, residential_address_id, consent_given_at, consent_version, status, submitted_at)
  select p_uid, 'Dummy Person', '00000-*******-0', p_uid || '/f.jpg', p_uid || '/b.jpg', p_uid || '/p.jpg', a.id, now(), 'test', 'verified', now()
  from a;
$$;
select pg_temp.verify('51000000-0000-4000-8000-000000000001');
select pg_temp.verify('52000000-0000-4000-8000-000000000001');
select pg_temp.verify('53000000-0000-4000-8000-000000000001');

update public.provider_profiles set is_listed = true
 where user_id in ('51000000-0000-4000-8000-000000000001', '53000000-0000-4000-8000-000000000001');
insert into public.provider_services (id, provider_id, category_id, title, engagement_type, pricing_unit, price_pkr) values
  ('51000000-5555-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001',
   (select id from public.service_categories where slug = 'cleaning'), 'Cleaning', 'one_time', 'hourly', 700),
  ('53000000-5555-4000-8000-000000000001', '53000000-0000-4000-8000-000000000001',
   (select id from public.service_categories where slug = 'cooking'), 'Cooking', 'one_time', 'hourly', 800);

create function pg_temp.book(p_id uuid, p_customer uuid, p_provider uuid, p_service uuid, p_status public.booking_status, p_start timestamptz)
returns void language sql as $$
  insert into public.bookings (id, customer_id, provider_id, service_id, category_id, engagement_type, pricing_unit,
    unit_price_pkr, quantity, total_price_pkr, starts_at, ends_at, address_id, status, response_due_at)
  select p_id, p_customer, p_provider, s.id, s.category_id, 'one_time', 'hourly', 800, 2, 1600, p_start, p_start + interval '2 hours',
         (select id from public.addresses where user_id = p_customer and is_primary), p_status, p_start
  from public.provider_services s where s.id = p_service;
$$;
-- V booked S in the past (so V may read S's profile), and has a pending booking with D.
select pg_temp.book('5b0b0000-0000-4000-8000-000000000001', '52000000-0000-4000-8000-000000000001',
  '51000000-0000-4000-8000-000000000001', '51000000-5555-4000-8000-000000000001', 'completed', now() - interval '5 days');
select pg_temp.book('5b0b0000-0000-4000-8000-000000000002', '52000000-0000-4000-8000-000000000001',
  '53000000-0000-4000-8000-000000000001', '53000000-5555-4000-8000-000000000001', 'pending', now() + interval '3 days');

-- A live session for S.
insert into auth.sessions (id, user_id, created_at, updated_at)
values ('5e550000-0000-4000-8000-000000000001', '51000000-0000-4000-8000-000000000001', now(), now());

-- D: an open job post with W's application, and D's own application to another post.
insert into public.job_posts (id, customer_id, title, category_ids, engagement_type, monthly_salary_pkr, city_id,
  area_name, working_days, accommodation_provided, start_date, responsibilities)
select x.id, x.cust, 'Live-in cleaner',
       array[(select id from public.service_categories where slug = 'cleaning')]::smallint[], 'live_in', 40000,
       (select id from public.cities where slug = 'sus-city'), 'Town', array[1, 2]::smallint[], true,
       current_date + 30, 'Cleaning for a family of four, every day.'
from (values ('53000000-7777-4000-8000-000000000001'::uuid, '53000000-0000-4000-8000-000000000001'::uuid),
             ('52000000-7777-4000-8000-000000000001'::uuid, '52000000-0000-4000-8000-000000000001'::uuid)) as x(id, cust);
insert into public.job_applications (id, job_id, worker_id, status) values
  ('54000000-8888-4000-8000-000000000001', '53000000-7777-4000-8000-000000000001', '54000000-0000-4000-8000-000000000001', 'applied'),
  ('53000000-8888-4000-8000-000000000001', '52000000-7777-4000-8000-000000000001', '53000000-0000-4000-8000-000000000001', 'applied');

-- D's files and somebody else's.
insert into storage.objects (bucket_id, name, owner_id) values
  ('identity-documents', '53000000-0000-4000-8000-000000000001/f.jpg', '53000000-0000-4000-8000-000000000001'),
  ('avatars',            '53000000-0000-4000-8000-000000000001/me.jpg', '53000000-0000-4000-8000-000000000001'),
  ('identity-documents', '52000000-0000-4000-8000-000000000001/f.jpg', '52000000-0000-4000-8000-000000000001');

-- =============================================================================
-- Timed suspension
-- =============================================================================
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"52000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select public.admin_set_suspended('51000000-0000-4000-8000-000000000001', true, 'Rude to customers', now() + interval '2 days')$$,
  '42501', null, 'a non-admin cannot suspend');

select set_config('request.jwt.claims', '{"sub":"5a000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select public.admin_set_suspended('5a000000-0000-4000-8000-000000000001', true, 'Testing myself', null)$$,
  '42501', null, 'an admin cannot suspend themselves');
select throws_ok($$select public.admin_set_suspended('51000000-0000-4000-8000-000000000001', true, 'Rude to customers', now() - interval '1 hour')$$,
  '22023', null, 'an end in the past is refused');
select throws_ok($$select public.admin_set_suspended('51000000-0000-4000-8000-000000000001', true, 'Rude to customers', now() + interval '6 years')$$,
  '22023', null, 'an end more than 5 years away is refused');
select throws_ok($$select public.admin_set_suspended('51000000-0000-4000-8000-000000000001', true, 'bad', null)$$,
  '22023', null, 'a reason is required');
select lives_ok($$select public.admin_set_suspended('51000000-0000-4000-8000-000000000001', true, 'Rude to customers', now() + interval '2 days')$$,
  'an admin suspends for 2 days');
reset role;

select ok((select suspended_until between now() + interval '47 hours' and now() + interval '49 hours'
           from public.profiles where id = '51000000-0000-4000-8000-000000000001'), 'the end of the suspension is stored');
select ok((select banned_until = p.suspended_until from auth.users u join public.profiles p on p.id = u.id
           where u.id = '51000000-0000-4000-8000-000000000001'), 'the login is banned for the same period');
select is((select count(*)::int from auth.sessions where user_id = '51000000-0000-4000-8000-000000000001'), 0, 'existing sessions are revoked');
select ok(private.is_suspended('51000000-0000-4000-8000-000000000001'), 'the account counts as suspended');
select ok(not private.is_active_account('51000000-0000-4000-8000-000000000001'), 'a suspended account is not active');
select ok(not private.is_provider_public('51000000-0000-4000-8000-000000000001'), 'a suspended provider leaves search');
select ok(exists (select 1 from public.admin_audit_logs where action = 'user.suspend'
                  and target_id = '51000000-0000-4000-8000-000000000001' and after_data ? 'until'), 'the suspension is audited with its end');

-- What other people see.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"52000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select ok((select suspended_at is not null and suspended_until is not null from public.profiles
           where id = '51000000-0000-4000-8000-000000000001'), 'a booking counterpart can see the suspension status');
select throws_ok($$select suspension_reason from public.profiles where id = '51000000-0000-4000-8000-000000000001'$$,
  '42501', null, 'the suspension reason stays admin-only');
select is((select count(*)::int from public.profiles where id = '54000000-0000-4000-8000-000000000001'), 0,
  'strangers'' profiles are still not readable');
set local role anon;
select is(public.get_account_status('51000000-0000-4000-8000-000000000001'), 'suspended', 'anyone sees a provider as suspended');
select is(public.get_account_status('52000000-0000-4000-8000-000000000001'), null, 'non-providers report nothing');
select throws_ok($$select suspended_until from public.profiles limit 1$$, '42501', null, 'anonymous visitors cannot read suspension dates');
reset role;

select ok(has_column_privilege('authenticated', 'public.profiles', 'deleted_at', 'select'), 'signed-in users can read deleted_at');

-- Admin directory and stats.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"5a000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select ok((select is_suspended and suspended_until is not null from public.admin_list_users(p_user_id => '51000000-0000-4000-8000-000000000001')),
  'the admin directory shows the running suspension');
select is((select count(*)::int from public.admin_list_users(p_status => 'suspended') where id = '51000000-0000-4000-8000-000000000001'), 1,
  'the suspended filter finds the account');
select ok((public.admin_platform_stats() ->> 'suspended_users')::int >= 1, 'stats count running suspensions');
reset role;

-- The suspension runs out by itself.
update public.profiles set suspended_until = now() - interval '1 minute' where id = '51000000-0000-4000-8000-000000000001';
select ok(not private.is_suspended('51000000-0000-4000-8000-000000000001'), 'an ended suspension no longer counts');
select ok(private.is_active_account('51000000-0000-4000-8000-000000000001'), 'the account is active again');
select ok(private.is_provider_public('51000000-0000-4000-8000-000000000001'), 'the provider is back in search');
select is(public.get_account_status('51000000-0000-4000-8000-000000000001'), null, 'no status is shown after it ends');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"5a000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select is((select count(*)::int from public.admin_list_users(p_status => 'active') where id = '51000000-0000-4000-8000-000000000001'), 1,
  'the directory lists it as active');
select ok((select not is_suspended and suspension_reason is null from public.admin_list_users(p_user_id => '51000000-0000-4000-8000-000000000001')),
  'an ended suspension shows no reason');

-- Indefinite suspension, then reinstatement.
select lives_ok($$select public.admin_set_suspended('51000000-0000-4000-8000-000000000001', true, 'Repeated no-shows', null)$$,
  'an admin suspends until further notice');
reset role;
select ok((select banned_until = 'infinity' from auth.users where id = '51000000-0000-4000-8000-000000000001'), 'the login ban has no end');
select ok(private.is_suspended('51000000-0000-4000-8000-000000000001'), 'an open-ended suspension counts');
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"5a000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select lives_ok($$select public.admin_set_suspended('51000000-0000-4000-8000-000000000001', false, 'Appeal accepted', null)$$, 'an admin reinstates');
reset role;
select ok((select banned_until is null from auth.users where id = '51000000-0000-4000-8000-000000000001'), 'the login ban is lifted');
select ok((select suspended_at is null and suspended_until is null and suspension_reason is null
           from public.profiles where id = '51000000-0000-4000-8000-000000000001'), 'the suspension is cleared');
select ok(exists (select 1 from public.admin_audit_logs where action = 'user.reinstate'
                  and target_id = '51000000-0000-4000-8000-000000000001'), 'reinstatement is audited');

-- =============================================================================
-- Admin deletes an account
-- =============================================================================
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"52000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select * from public.admin_delete_account('53000000-0000-4000-8000-000000000001', 'Dana Delete', 'Fake identity documents')$$,
  '42501', null, 'a non-admin cannot delete accounts');
select set_config('request.jwt.claims', '{"sub":"5a000000-0000-4000-8000-000000000001","role":"authenticated"}', true);
select throws_ok($$select * from public.admin_delete_account('5a000000-0000-4000-8000-000000000001', 'Admin A', 'Testing myself')$$,
  '42501', null, 'an admin cannot delete their own account');
select throws_ok($$select * from public.admin_delete_account('5b000000-0000-4000-8000-000000000001', 'Admin B', 'Not needed any more')$$,
  '55000', null, 'another admin cannot be deleted while still an admin');
select throws_ok($$select * from public.admin_delete_account('53000000-0000-4000-8000-000000000001', 'Dana', 'Fake identity documents')$$,
  '22023', null, 'the account name must be typed exactly');
select throws_ok($$select * from public.admin_delete_account('53000000-0000-4000-8000-000000000001', 'Dana Delete', 'no')$$,
  '22023', null, 'a reason is required');
select is((select count(*)::int from public.admin_delete_account('53000000-0000-4000-8000-000000000001', ' dana delete ', 'Fake identity documents')), 2,
  'the admin deletes the account and gets its files back for removal');
select throws_ok($$select * from public.admin_delete_account('53000000-0000-4000-8000-000000000001', 'Deleted user', 'Fake identity documents')$$,
  '55000', null, 'an account cannot be deleted twice');
reset role;

select ok((select deleted_at is not null and display_name = 'Deleted user' from public.profiles
           where id = '53000000-0000-4000-8000-000000000001'), 'the profile is anonymised');
select is((select email from auth.users where id = '53000000-0000-4000-8000-000000000001'),
  '53000000-0000-4000-8000-000000000001@deleted.invalid', 'the login is closed and the email freed');
select is((select count(*)::int from public.identity_verifications where user_id = '53000000-0000-4000-8000-000000000001'), 0,
  'identity records are erased');
select ok((select status = 'cancelled' and cancellation_reason like 'Cancelled by GharSaathi%' from public.bookings
           where id = '5b0b0000-0000-4000-8000-000000000002'), 'the pending booking is cancelled');
select ok(exists (select 1 from public.notifications where user_id = '52000000-0000-4000-8000-000000000001' and type = 'booking.cancelled'),
  'the other side is notified');
select is((select status::text from public.job_posts where id = '53000000-7777-4000-8000-000000000001'), 'closed', 'the open job post is closed');
select is((select status::text from public.job_applications where id = '54000000-8888-4000-8000-000000000001'), 'not_selected',
  'applicants to that post are told they were not selected');
select is((select status::text from public.job_applications where id = '53000000-8888-4000-8000-000000000001'), 'withdrawn',
  'the deleted account''s own application is withdrawn');
select ok(exists (select 1 from public.admin_audit_logs where action = 'user.delete'
                  and target_id = '53000000-0000-4000-8000-000000000001' and reason = 'Fake identity documents'
                  and (after_data ->> 'bookings_cancelled')::int = 1), 'the deletion is audited');
select ok(exists (select 1 from public.account_deletions where user_id = '53000000-0000-4000-8000-000000000001'), 'the deletion is recorded');
select is(public.get_account_status('53000000-0000-4000-8000-000000000001'), 'deleted', 'the provider shows as deleted');

-- Storage: admins may remove files of deleted accounts only.
select ok(private.is_deleted_account_folder('identity-documents', '53000000-0000-4000-8000-000000000001/f.jpg'),
  'files of a deleted account are removable by an admin');
select ok(not private.is_deleted_account_folder('identity-documents', '52000000-0000-4000-8000-000000000001/f.jpg'),
  'files of active accounts are not');

select * from finish();
rollback;
