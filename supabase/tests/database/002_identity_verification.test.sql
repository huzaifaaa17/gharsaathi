-- pgTAP tests for migration 2 (identity verification).
begin;
create extension if not exists pgtap with schema extensions;
select plan(36);

-- Fixtures ---------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('11111111-1111-4111-8111-111111111111', 'alice@test.local', '{"display_name":"Alice"}', 'authenticated', 'authenticated'),
  ('22222222-2222-4222-8222-222222222222', 'bob@test.local',   '{"display_name":"Bob","signup_role":"nurse"}', 'authenticated', 'authenticated'),
  ('44444444-4444-4444-8444-444444444444', 'root@test.local',  '{"display_name":"Root"}', 'authenticated', 'authenticated');
insert into public.user_roles (user_id, role) values ('44444444-4444-4444-8444-444444444444', 'admin');

insert into public.cities (slug, name) values ('test-city', 'Test City');
insert into public.areas (city_id, slug, name)
  select id, 'test-area', 'Test Area' from public.cities where slug = 'test-city';

-- Simulated uploads (DUMMY files — never real CNICs).
insert into storage.objects (bucket_id, name, owner_id) values
  ('identity-documents', '11111111-1111-4111-8111-111111111111/front.jpg', '11111111-1111-4111-8111-111111111111'),
  ('identity-documents', '11111111-1111-4111-8111-111111111111/back.jpg',  '11111111-1111-4111-8111-111111111111'),
  ('identity-documents', '11111111-1111-4111-8111-111111111111/photo.jpg', '11111111-1111-4111-8111-111111111111'),
  ('identity-documents', '22222222-2222-4222-8222-222222222222/front.jpg', '22222222-2222-4222-8222-222222222222'),
  ('identity-documents', '22222222-2222-4222-8222-222222222222/back.jpg',  '22222222-2222-4222-8222-222222222222'),
  ('identity-documents', '22222222-2222-4222-8222-222222222222/photo.jpg', '22222222-2222-4222-8222-222222222222');

create temp table t_area as select id, city_id from public.areas where slug = 'test-area';
grant select on t_area to authenticated;

select ok(not (select public from storage.buckets where id = 'identity-documents'), 'identity bucket is private');

-- Alice submits ------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","role":"authenticated"}', true);

select is(private.identity_status('11111111-1111-4111-8111-111111111111'), 'not_submitted', 'status starts as not_submitted');

select throws_ok(
  $$select public.submit_identity_verification('Alice Khan', '35202-1234567-1',
      '11111111-1111-4111-8111-111111111111/front.jpg', '11111111-1111-4111-8111-111111111111/back.jpg',
      '11111111-1111-4111-8111-111111111111/photo.jpg', 'House 1, Street 2', (select city_id from t_area), '  Johar   Town ', null, false, 'v1')$$,
  '22023', null, 'submission without consent is refused');

select throws_ok(
  $$select public.submit_identity_verification('Alice Khan', '35202-1234567-1',
      '22222222-2222-4222-8222-222222222222/front.jpg', '11111111-1111-4111-8111-111111111111/back.jpg',
      '11111111-1111-4111-8111-111111111111/photo.jpg', 'House 1, Street 2', (select city_id from t_area), '  Johar   Town ', null, true, 'v1')$$,
  '42501', null, 'cannot submit another user''s document');

select throws_ok(
  $$select public.submit_identity_verification('Alice Khan', '35202-1234567-1',
      '11111111-1111-4111-8111-111111111111/missing.jpg', '11111111-1111-4111-8111-111111111111/back.jpg',
      '11111111-1111-4111-8111-111111111111/photo.jpg', 'House 1, Street 2', (select city_id from t_area), '  Johar   Town ', null, true, 'v1')$$,
  '22023', null, 'cannot submit a document that was never uploaded');

select throws_ok(
  $$select public.submit_identity_verification('Alice Khan', '3520212345671',
      '11111111-1111-4111-8111-111111111111/front.jpg', '11111111-1111-4111-8111-111111111111/back.jpg',
      '11111111-1111-4111-8111-111111111111/photo.jpg', 'House 1, Street 2', (select city_id from t_area), '  Johar   Town ', null, true, 'v1')$$,
  '23514', null, 'CNIC must be in 12345-1234567-1 format');

select throws_ok(
  $$select public.submit_identity_verification('Alice Khan', '35202-1234567-1',
      '11111111-1111-4111-8111-111111111111/front.jpg', '11111111-1111-4111-8111-111111111111/back.jpg',
      '11111111-1111-4111-8111-111111111111/photo.jpg', 'House 1, Street 2', (select city_id from t_area), ' x ', null, true, 'v1')$$,
  '22023', null, 'a town shorter than 2 characters is refused');
select throws_ok(
  $$select public.submit_identity_verification('Alice Khan', '35202-1234567-1',
      '11111111-1111-4111-8111-111111111111/front.jpg', '11111111-1111-4111-8111-111111111111/back.jpg',
      '11111111-1111-4111-8111-111111111111/photo.jpg', 'House 1, Street 2', 32000::smallint, 'Gulberg', null, true, 'v1')$$,
  '22023', null, 'an unknown city is refused');

select is(
  public.submit_identity_verification('Alice Khan', '35202-1234567-1',
      '11111111-1111-4111-8111-111111111111/front.jpg', '11111111-1111-4111-8111-111111111111/back.jpg',
      '11111111-1111-4111-8111-111111111111/photo.jpg', 'House 1, Street 2', (select city_id from t_area), '  Johar   Town ', 'Near park', true, 'v1'),
  'pending'::public.verification_status, 'valid submission becomes pending');

select is((select count(*)::int from public.addresses where is_primary), 1, 'residential address saved as primary');
select is((select area_name from public.addresses where is_primary), 'Johar Town', 'typed town is stored, with spaces tidied');
select ok((select city_id is not null and area_id is null from public.addresses where is_primary),
  'address keeps the city and no area-list id');
select is((select full_legal_name from public.user_private), 'Alice Khan', 'legal name copied to private row');
select is((select cnic_masked from public.identity_verifications), '35202-*******-1', 'only a masked CNIC is stored in the exposed table');
select throws_ok($$select * from private.identity_cnic$$, '42501', null, 'clients cannot read the encrypted CNIC table');
select throws_ok($$select public.admin_reveal_cnic('11111111-1111-4111-8111-111111111111')$$, '42501', null, 'non-admins cannot reveal a CNIC');

select throws_ok(
  $$select public.submit_identity_verification('Alice Khan', '35202-1234567-1',
      '11111111-1111-4111-8111-111111111111/front.jpg', '11111111-1111-4111-8111-111111111111/back.jpg',
      '11111111-1111-4111-8111-111111111111/photo.jpg', 'House 1, Street 2', (select city_id from t_area), '  Johar   Town ', null, true, 'v1')$$,
  '55000', null, 'cannot resubmit while pending');

select throws_ok(
  $$update public.identity_verifications set status = 'verified'$$,
  '42501', null, 'users cannot change their own status');

select throws_ok(
  $$select public.admin_review_identity('11111111-1111-4111-8111-111111111111', 'verified')$$,
  '42501', null, 'non-admins cannot review');

select is(
  (select count(*)::int from storage.objects where bucket_id = 'identity-documents'),
  3, 'a user can list only their own identity documents');

select throws_ok(
  $$insert into storage.objects (bucket_id, name, owner_id) values
    ('identity-documents', '11111111-1111-4111-8111-111111111111/new.jpg', '11111111-1111-4111-8111-111111111111')$$,
  '42501', null, 'documents are frozen while a submission is pending');

-- Bob: privacy and duplicate CNIC -----------------------------------------------
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","role":"authenticated"}', true);

select is((select count(*)::int from public.identity_verifications), 0, 'other users cannot see a submission');
select is((select count(*)::int from public.addresses), 0, 'other users cannot see addresses');

select throws_ok(
  $$insert into storage.objects (bucket_id, name, owner_id) values
    ('identity-documents', '11111111-1111-4111-8111-111111111111/evil.jpg', '22222222-2222-4222-8222-222222222222')$$,
  '42501', null, 'cannot upload into another user''s folder');

select throws_ok(
  $$select public.submit_identity_verification('Bob Ali', '35202-1234567-1',
      '22222222-2222-4222-8222-222222222222/front.jpg', '22222222-2222-4222-8222-222222222222/back.jpg',
      '22222222-2222-4222-8222-222222222222/photo.jpg', 'Flat 9, Block C', (select city_id from t_area), '  Johar   Town ', null, true, 'v1')$$,
  '23505', null, 'the same CNIC cannot back two accounts');

-- Admin review --------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"44444444-4444-4444-8444-444444444444","role":"authenticated"}', true);

select is((select count(*)::int from public.identity_verifications), 1, 'admins can see submissions');
select is(public.admin_reveal_cnic('11111111-1111-4111-8111-111111111111'), '35202-1234567-1', 'admin can decrypt the CNIC');
select ok(exists (select 1 from public.admin_audit_logs where action = 'identity.cnic_viewed'
                  and target_id = '11111111-1111-4111-8111-111111111111'), 'every CNIC reveal is audited');
select is(
  (select count(*)::int from storage.objects where bucket_id = 'identity-documents'),
  6, 'admins can read all identity documents (for signed URLs)');

select throws_ok(
  $$select public.admin_review_identity('11111111-1111-4111-8111-111111111111', 'rejected', null)$$,
  '22023', null, 'rejection requires a reason');

select lives_ok(
  $$select public.admin_review_identity('11111111-1111-4111-8111-111111111111', 'verified')$$,
  'admin can verify a pending submission');

select is(private.is_identity_verified('11111111-1111-4111-8111-111111111111'), true, 'user is now verified');

select ok(
  exists (select 1 from public.admin_audit_logs
          where action = 'identity.review' and target_id = '11111111-1111-4111-8111-111111111111'
            and after_data ->> 'status' = 'verified'),
  'review decision is audited');
select ok(
  not exists (select 1 from public.admin_audit_logs
              where coalesce(before_data::text, '') || coalesce(after_data::text, '') || coalesce(reason, '') like '%1234567%'),
  'audit log never contains the CNIC number');

select throws_ok(
  $$select public.admin_review_identity('11111111-1111-4111-8111-111111111111', 'rejected', 'second review', 'other')$$,
  '55000', null, 'a decided submission cannot be reviewed again');

select lives_ok(
  $$select public.admin_revoke_identity('11111111-1111-4111-8111-111111111111', 'Fraud report received')$$,
  'admin can revoke a verification with a reason');

select * from finish();
rollback;
