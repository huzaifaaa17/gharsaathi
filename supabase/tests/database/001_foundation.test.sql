-- pgTAP tests for migration 1 (foundation): RLS, role safety, privileges.
-- Run with: npm run test:db
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

-- ---------------------------------------------------------------------------
-- Fixtures: three users created through the real sign-up trigger.
-- ---------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'alice@test.local',
     '{"display_name":"Alice","phone":"+923001111111","signup_role":"customer"}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'bob@test.local',
     '{"display_name":"Bob","phone":"+923002222222","signup_role":"nurse"}', 'authenticated', 'authenticated'),
  ('33333333-3333-4333-8333-333333333333', 'mallory@test.local',
     '{"display_name":"Mallory","phone":"not-a-phone","signup_role":"admin"}', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-8444-444444444444', 'root@test.local',
     '{"display_name":"Root"}', 'authenticated', 'authenticated');
insert into public.user_roles (user_id, role) values ('44444444-4444-4444-8444-444444444444', 'admin');

-- ---------------------------------------------------------------------------
-- Schema-level guarantees
-- ---------------------------------------------------------------------------
select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity),
  0, 'RLS is enabled on every table in public'
);
select ok(
  not exists (select 1 from information_schema.role_routine_grants
              where routine_schema = 'private' and routine_name = 'log_admin_action'
                and grantee in ('anon', 'authenticated', 'PUBLIC')),
  'clients cannot call private.log_admin_action'
);

-- ---------------------------------------------------------------------------
-- Sign-up trigger
-- ---------------------------------------------------------------------------
select is((select role::text from public.user_roles where user_id = '22222222-2222-4222-8222-222222222222'),
  'nurse', 'sign-up stores the selected provider role');
select is((select array_agg(role::text) from public.user_roles where user_id = '33333333-3333-4333-8333-333333333333'),
  array['customer'], 'admin cannot be self-selected at sign-up (falls back to customer)');
select is((select phone from public.user_private where user_id = '33333333-3333-4333-8333-333333333333'),
  null, 'malformed phone in metadata is discarded');
select is((select phone from public.user_private where user_id = '11111111-1111-4111-8111-111111111111'),
  '+923001111111', 'valid phone is stored');
select is((select phone_verified_at from public.user_private where user_id = '11111111-1111-4111-8111-111111111111'),
  null, 'phone is not marked verified at sign-up');

-- ---------------------------------------------------------------------------
-- Anonymous visitor
-- ---------------------------------------------------------------------------
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select is((select count(*)::int from public.profiles), 0, 'anon sees no profiles except listed, verified providers');
select throws_ok('select * from public.user_private', '42501', null, 'anon cannot read private contact data');
select lives_ok('select * from public.cities', 'anon can read cities');

-- ---------------------------------------------------------------------------
-- Alice (customer)
-- ---------------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);

select is((select count(*)::int from public.profiles), 1, 'a user sees only their own profile');
select is((select count(*)::int from public.user_private), 1, 'a user sees only their own private row');
select is((select count(*)::int from public.user_roles), 1, 'a user sees only their own roles');
select is((select count(*)::int from public.admin_audit_logs), 0, 'non-admins cannot read the audit log');

select throws_ok(
  $$insert into public.user_roles (user_id, role) values ('11111111-1111-4111-8111-111111111111', 'admin')$$,
  '42501', null, 'users cannot insert roles directly');
select throws_ok($$select public.request_role('admin')$$, '42501', null, 'request_role refuses admin');
select lives_ok($$select public.request_role('house_helper')$$, 'request_role adds a non-admin role');
select throws_ok(
  $$select public.admin_set_role('11111111-1111-4111-8111-111111111111', 'admin', true)$$,
  '42501', null, 'non-admins cannot call admin_set_role');

select throws_ok(
  $$update public.user_private set phone_verified_at = now() where user_id = '11111111-1111-4111-8111-111111111111'$$,
  '42501', null, 'users cannot mark their own phone verified');

update public.profiles set display_name = 'Bob Hacked' where id = '22222222-2222-4222-8222-222222222222';
update public.profiles set display_name = 'Alice Khan' where id = '11111111-1111-4111-8111-111111111111';

-- ---------------------------------------------------------------------------
-- Root (admin)
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);

select is((select display_name from public.profiles where id = '22222222-2222-4222-8222-222222222222'),
  'Bob', 'a user cannot update someone else''s profile');
select is((select display_name from public.profiles where id = '11111111-1111-4111-8111-111111111111'),
  'Alice Khan', 'a user can update their own profile');
select is((select count(*)::int from public.profiles where id in (
  '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222',
  '33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444')), 4, 'admins can read all profiles');

select lives_ok(
  $$select public.admin_set_role('22222222-2222-4222-8222-222222222222', 'physiotherapist', true, 'test grant')$$,
  'admin can grant a role');
select is(
  (select count(*)::int from public.admin_audit_logs
   where action = 'role.grant' and target_id = '22222222-2222-4222-8222-222222222222'
     and admin_id = '44444444-4444-4444-8444-444444444444'),
  1, 'role grants are written to the audit log');

select * from finish();
rollback;
