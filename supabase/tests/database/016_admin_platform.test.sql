-- pgTAP tests for migration 19: admin statistics, identity rejection reasons,
-- listing blocks, service disabling, admin cancellation, user directory,
-- document-access audit. Every admin action must be admin-only and audited.
begin;
create extension if not exists pgtap with schema extensions;
select plan(40);

-- Fixtures ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'cust@test.local',  '{"display_name":"Cust"}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'help@test.local',  '{"display_name":"Helper","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'new@test.local',   '{"display_name":"Newcomer"}', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-8444-444444444444', 'root@test.local',  '{"display_name":"Root"}', 'authenticated', 'authenticated');
insert into public.user_roles (user_id, role) values ('44444444-4444-4444-8444-444444444444', 'admin');
update public.user_private set phone = '+923001112233' where user_id = '11111111-1111-4111-8111-111111111111';

insert into public.cities (slug, name) values ('test-city', 'Test City');
insert into public.areas (city_id, slug, name) select id, 'test-area', 'Test Area' from public.cities where slug = 'test-city';

create function pg_temp.submit(p_uid uuid, p_status public.verification_status) returns void language sql as $$
  with a as (
    insert into public.addresses (user_id, address_line, area_id, is_primary)
    values (p_uid, 'House 1, Test Street', (select id from public.areas where slug = 'test-area'), true)
    returning id
  )
  insert into public.identity_verifications (user_id, full_legal_name, cnic_masked, cnic_front_path, cnic_back_path,
    photo_path, residential_address_id, consent_given_at, consent_version, status, submitted_at)
  select p_uid, 'Dummy Person', '00000-*******-0', p_uid || '/f.jpg', p_uid || '/b.jpg', p_uid || '/p.jpg', a.id, now(), 'test', p_status, now()
  from a;
$$;
select pg_temp.submit('11111111-1111-4111-8111-111111111111', 'verified');
select pg_temp.submit('22222222-2222-4222-8222-222222222222', 'verified');
select pg_temp.submit('33333333-3333-4333-8333-333333333333', 'pending');

-- A listed helper with an active service, and a confirmed live-in agreement.
update public.provider_profiles set is_listed = true where user_id = '22222222-2222-4222-8222-222222222222';
insert into public.provider_services (id, provider_id, category_id, title, engagement_type, pricing_unit, price_pkr)
select 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', '22222222-2222-4222-8222-222222222222', c.id, 'Cooking and cleaning',
       'live_in', 'monthly', 40000
from public.service_categories c where 'house_helper' = any (c.allowed_roles) and 'live_in' = any (c.allowed_engagements) limit 1;
insert into public.bookings (id, customer_id, provider_id, service_id, category_id, engagement_type, pricing_unit,
  unit_price_pkr, quantity, total_price_pkr, starts_at, ends_at, address_id, status, response_due_at)
select 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222',
       s.id, s.category_id, 'live_in', 'monthly', 40000, 1, 40000, now() + interval '2 days', null,
       (select id from public.addresses where user_id = '11111111-1111-4111-8111-111111111111'), 'confirmed', now() + interval '1 day'
from public.provider_services s where s.id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';

-- Non-admins are refused everywhere ------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);
select throws_ok($$select public.admin_platform_stats()$$, '42501', null, 'non-admins cannot read platform stats');
select throws_ok($$select * from public.admin_list_users()$$, '42501', null, 'non-admins cannot list users');
select throws_ok($$select public.admin_set_listing_blocked('22222222-2222-4222-8222-222222222222', true, 'spam listing')$$,
  '42501', null, 'non-admins cannot block listings');
select throws_ok($$select public.admin_set_service_disabled('dddddddd-dddd-4ddd-8ddd-dddddddddddd', true, 'bad service')$$,
  '42501', null, 'non-admins cannot disable services');
select throws_ok($$select public.admin_cancel_booking('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'not allowed')$$,
  '42501', null, 'non-admins cannot cancel bookings as admin');
select throws_ok($$select public.admin_log_document_access('identity_documents', 'identity_verifications', 'x')$$,
  '42501', null, 'non-admins cannot write audit entries');
select throws_ok($$select public.admin_review_identity('33333333-3333-4333-8333-333333333333', 'verified')$$,
  '42501', null, 'non-admins cannot review identities');
select is((select count(*)::int from public.admin_audit_logs), 0, 'non-admins cannot read the audit log');

-- Statistics ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select is((public.admin_platform_stats() ->> 'users')::int, 4, 'stats count users');
select is((public.admin_platform_stats() -> 'users_by_role' ->> 'house_helper')::int, 1, 'stats count house helpers');
select is((public.admin_platform_stats() ->> 'pending_identity')::int, 1, 'stats count pending identity checks');
select is((public.admin_platform_stats() ->> 'active_employment')::int, 1, 'stats count active employment agreements');
select is((public.admin_platform_stats() ->> 'bookings_total')::int, 1, 'stats count bookings');

-- User directory -------------------------------------------------------------------
select is((select count(*)::int from public.admin_list_users()), 4, 'admin lists all users');
select is((select email from public.admin_list_users(p_search => 'cust@')), 'cust@test.local', 'search by email');
select is((select count(*)::int from public.admin_list_users(p_search => '3001112233')), 1, 'search by phone');
select is((select count(*)::int from public.admin_list_users(p_role => 'house_helper')), 1, 'filter by role');
select is((select identity_status from public.admin_list_users(p_user_id => '33333333-3333-4333-8333-333333333333')),
  'pending'::public.verification_status, 'directory shows identity status');
select ok(not exists (
  select 1 from pg_proc, unnest(proargnames) as a(name)
  where oid = 'public.admin_list_users'::regproc and a.name ilike '%cnic%'),
  'directory never returns CNIC data');

-- Identity review with reasons ---------------------------------------------------------
select throws_ok($$select public.admin_review_identity('33333333-3333-4333-8333-333333333333', 'rejected', 'Photo too blurry')$$,
  '22023', 'Choose a rejection reason', 'rejection needs a structured reason');
select lives_ok($$select public.admin_review_identity('33333333-3333-4333-8333-333333333333', 'resubmission_required',
  'The photo of the back side is blurry, please retake it', 'document_unreadable')$$, 'admin asks for resubmission with a reason');
select is((select rejection_reason from public.identity_verifications where user_id = '33333333-3333-4333-8333-333333333333'),
  'document_unreadable'::public.identity_rejection_reason, 'reason is stored');
select ok(exists (select 1 from public.admin_audit_logs where action = 'identity.review'
  and after_data ->> 'rejection_reason' = 'document_unreadable'), 'reason is audited');
reset role;
select ok(exists (select 1 from public.notifications where user_id = '33333333-3333-4333-8333-333333333333'
  and type = 'identity.resubmission_required'), 'the user is notified');
set local role authenticated;

-- Listing block --------------------------------------------------------------------------
select lives_ok($$select public.admin_set_listing_blocked('22222222-2222-4222-8222-222222222222', true, 'Fake reviews reported')$$,
  'admin blocks a listing');
select ok(not private.is_provider_public('22222222-2222-4222-8222-222222222222'), 'blocked provider is no longer public');
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select throws_ok($$update public.provider_profiles set is_listed = true where user_id = '22222222-2222-4222-8222-222222222222'$$,
  '42501', null, 'provider cannot relist while blocked');
select throws_ok($$update public.provider_profiles set listing_blocked_at = null where user_id = '22222222-2222-4222-8222-222222222222'$$,
  '42501', null, 'provider cannot clear the block');

-- Service disabling ---------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select throws_ok($$select public.admin_set_service_disabled('dddddddd-dddd-4ddd-8ddd-dddddddddddd', true, 'x')$$,
  '22023', null, 'disabling needs a reason');
select lives_ok($$select public.admin_set_service_disabled('dddddddd-dddd-4ddd-8ddd-dddddddddddd', true, 'Misleading description')$$,
  'admin disables a service');
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);
select throws_ok($$update public.provider_services set is_active = true where id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'$$,
  '42501', null, 'provider cannot reactivate a disabled service');

-- Admin cancellation ------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);
select lives_ok($$select public.admin_cancel_booking('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Safety complaint upheld')$$,
  'admin cancels an agreement');
select is((select status from public.bookings where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 'cancelled'::public.booking_status,
  'agreement is cancelled');
select throws_ok($$select public.admin_cancel_booking('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'Safety complaint upheld')$$,
  '55000', null, 'a cancelled booking cannot be cancelled again');

-- Document access audit ------------------------------------------------------------------------
select lives_ok($$select public.admin_log_document_access('identity_documents', 'identity_verifications', '33333333-3333-4333-8333-333333333333')$$,
  'opening documents is recorded');
select throws_ok($$select public.admin_log_document_access('anything', 'profiles', 'x')$$,
  '22023', null, 'only known document kinds can be recorded');

-- Everything sensitive was audited -------------------------------------------------------------
select is((select array_agg(distinct action order by action) from public.admin_audit_logs),
  array['booking.cancel', 'document.viewed', 'identity.review', 'listing.block', 'service.disable'],
  'every admin action left an audit entry');
select ok((select bool_and(admin_id = '44444444-4444-4444-8444-444444444444') from public.admin_audit_logs),
  'audit entries record which admin acted');
select throws_ok($$delete from public.admin_audit_logs$$, '42501', null, 'the audit log cannot be deleted');
select throws_ok($$update public.admin_audit_logs set reason = 'x'$$, '42501', null, 'the audit log cannot be edited');

select * from finish();
rollback;
