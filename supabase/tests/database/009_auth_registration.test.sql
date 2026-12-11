-- pgTAP tests for registration: the sign-up trigger, role assignment, multi-role
-- accounts and the phone-verification sync (migration 10).
-- All identities are DUMMY test data.
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

create function pg_temp.roles_of(p uuid) returns text[] language sql as
  $$ select coalesce(array_agg(role::text order by role::text), '{}') from public.user_roles where user_id = p $$;

-- Registration: one auth.users insert per sign-up form submission -----------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('d9000000-0000-4000-8000-000000000001', 'cust@test.local',   '{"display_name":"Ayesha Customer","phone":"+923001234567","signup_role":"customer"}', 'authenticated', 'authenticated'),
  ('d9000000-0000-4000-8000-000000000002', 'helper@test.local', '{"display_name":"Bilal Helper","signup_role":"house_helper"}', 'authenticated', 'authenticated'),
  ('d9000000-0000-4000-8000-000000000003', 'nurse@test.local',  '{"display_name":"Sana Nurse","signup_role":"nurse"}', 'authenticated', 'authenticated'),
  ('d9000000-0000-4000-8000-000000000004', 'physio@test.local', '{"display_name":"Omar Physio","signup_role":"physiotherapist"}', 'authenticated', 'authenticated'),
  -- Tampered sign-ups: a client tries to make itself admin.
  ('d9000000-0000-4000-8000-000000000005', 'evil1@test.local',  '{"display_name":"Evil One","signup_role":"admin"}', 'authenticated', 'authenticated'),
  ('d9000000-0000-4000-8000-000000000006', 'evil2@test.local',  '{"display_name":"Evil Two","signup_role":"ADMIN","roles":["admin"],"is_admin":true}', 'authenticated', 'authenticated'),
  -- Odd input: bad phone, blank name, no metadata at all.
  ('d9000000-0000-4000-8000-000000000007', 'odd.name@test.local', '{"display_name":"  ","phone":"0300-1234567"}', 'authenticated', 'authenticated'),
  ('d9000000-0000-4000-8000-000000000008', 'bare@test.local',   null, 'authenticated', 'authenticated');

select is(pg_temp.roles_of('d9000000-0000-4000-8000-000000000001'), array['customer'], 'customer sign-up gets the customer role');
select is(pg_temp.roles_of('d9000000-0000-4000-8000-000000000002'), array['house_helper'], 'house helper sign-up gets house_helper');
select is(pg_temp.roles_of('d9000000-0000-4000-8000-000000000003'), array['nurse'], 'nurse sign-up gets nurse');
select is(pg_temp.roles_of('d9000000-0000-4000-8000-000000000004'), array['physiotherapist'], 'physiotherapist sign-up gets physiotherapist');
select is(pg_temp.roles_of('d9000000-0000-4000-8000-000000000005'), array['customer'], 'signup_role=admin is downgraded to customer');
select is(pg_temp.roles_of('d9000000-0000-4000-8000-000000000006'), array['customer'], 'extra admin-ish metadata is ignored');
select is(pg_temp.roles_of('d9000000-0000-4000-8000-000000000008'), array['customer'], 'no metadata defaults to customer');
select is((select count(*)::int from public.user_roles where role = 'admin'
             and user_id::text like 'd9000000-%'), 0, 'no sign-up path produced an admin');

-- Profiles created by the triggers.
select is((select count(*)::int from public.profiles where id::text like 'd9000000-%'), 8, 'every sign-up gets a profile');
select is((select count(*)::int from public.user_private where user_id::text like 'd9000000-%'), 8, 'every sign-up gets a private row');
select ok(exists (select 1 from public.seeker_profiles where user_id = 'd9000000-0000-4000-8000-000000000001'), 'customer gets a seeker profile');
select ok(not exists (select 1 from public.provider_profiles where user_id = 'd9000000-0000-4000-8000-000000000001'), 'customer gets no provider profile');
select is((select count(*)::int from public.provider_profiles where user_id in
  ('d9000000-0000-4000-8000-000000000002','d9000000-0000-4000-8000-000000000003','d9000000-0000-4000-8000-000000000004')), 3,
  'each provider sign-up gets a provider profile');
select is((select display_name from public.profiles where id = 'd9000000-0000-4000-8000-000000000001'), 'Ayesha Customer', 'display name stored');
select is((select display_name from public.profiles where id = 'd9000000-0000-4000-8000-000000000007'), 'odd.name', 'blank name falls back to the email name');
select is((select phone from public.user_private where user_id = 'd9000000-0000-4000-8000-000000000001'), '+923001234567', 'valid phone stored privately');
select is((select phone from public.user_private where user_id = 'd9000000-0000-4000-8000-000000000007'), null, 'malformed phone is dropped, sign-up still succeeds');
select is((select phone_verified_at from public.user_private where user_id = 'd9000000-0000-4000-8000-000000000001'), null, 'phone is not verified at sign-up');

-- Multiple roles on one account ----------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d9000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

select lives_ok($$select public.request_role('nurse')$$, 'a customer can add the nurse role');
select lives_ok($$select public.request_role('nurse')$$, 'adding the same role twice is harmless');
select is(pg_temp.roles_of('d9000000-0000-4000-8000-000000000001'), array['customer','nurse'], 'account now holds two roles');
select throws_ok($$select public.request_role('admin')$$, '42501', null, 'request_role refuses admin');
select throws_ok($$insert into public.user_roles (user_id, role) values ('d9000000-0000-4000-8000-000000000001', 'admin')$$,
  '42501', null, 'users cannot insert role rows directly');
select throws_ok($$update public.user_roles set role = 'admin' where user_id = 'd9000000-0000-4000-8000-000000000001'$$,
  '42501', null, 'users cannot rewrite their role rows');
select throws_ok($$select public.admin_set_role('d9000000-0000-4000-8000-000000000001', 'admin', true)$$,
  '42501', null, 'admin_set_role is refused for non-admins');
select ok(not private.is_admin(), 'is_admin stays false');

reset role;
select ok(exists (select 1 from public.provider_profiles where user_id = 'd9000000-0000-4000-8000-000000000001'),
  'adding a provider role creates the provider profile');

-- Phone verification sync (migration 10) ---------------------------------------------
update auth.users set phone = '923001112223', phone_confirmed_at = now()
  where id = 'd9000000-0000-4000-8000-000000000002';
select ok((select phone = '+923001112223' and phone_verified_at is not null
           from public.user_private where user_id = 'd9000000-0000-4000-8000-000000000002'),
  'a phone confirmed by Supabase Auth is copied and marked verified');

update auth.users set phone = '14155550100', phone_confirmed_at = now()
  where id = 'd9000000-0000-4000-8000-000000000003';
select ok((select phone is null and phone_verified_at is null
           from public.user_private where user_id = 'd9000000-0000-4000-8000-000000000003'),
  'a non-Pakistani confirmed phone is not mirrored');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"d9000000-0000-4000-8000-000000000002","role":"authenticated"}', true);
update public.user_private set phone = '+923009998887' where user_id = 'd9000000-0000-4000-8000-000000000002';
reset role;
select ok((select phone = '+923009998887' and phone_verified_at is null
           from public.user_private where user_id = 'd9000000-0000-4000-8000-000000000002'),
  'changing the phone clears the verified stamp');

select * from finish();
rollback;
