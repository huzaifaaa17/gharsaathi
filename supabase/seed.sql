-- =============================================================================
-- GharSaathi development seed — LOCAL ONLY.
-- All people, emails and phone numbers below are fictional.
-- Never put real CNIC numbers or documents in seed data.
-- Sign in locally with password GharSaathi-dev-2026! or with an email code
-- (codes appear in Mailpit, http://127.0.0.1:54324).
-- =============================================================================

-- Cities and areas ------------------------------------------------------------
insert into public.cities (slug, name, name_ur, sort_order) values
  ('lahore',     'Lahore',     'لاہور',     1),
  ('karachi',    'Karachi',    'کراچی',     2),
  ('islamabad',  'Islamabad',  'اسلام آباد', 3),
  ('rawalpindi', 'Rawalpindi', 'راولپنڈی',  4),
  ('faisalabad', 'Faisalabad', 'فیصل آباد', 5),
  ('multan',     'Multan',     'ملتان',     6),
  ('peshawar',   'Peshawar',   'پشاور',     7)
on conflict do nothing;

insert into public.areas (city_id, slug, name)
select c.id, a.slug, a.name
from public.cities c
join (values
  ('lahore', 'dha', 'DHA'),
  ('lahore', 'gulberg', 'Gulberg'),
  ('lahore', 'johar-town', 'Johar Town'),
  ('lahore', 'model-town', 'Model Town'),
  ('lahore', 'bahria-town', 'Bahria Town'),
  ('karachi', 'clifton', 'Clifton'),
  ('karachi', 'dha', 'DHA'),
  ('karachi', 'gulshan-e-iqbal', 'Gulshan-e-Iqbal'),
  ('karachi', 'north-nazimabad', 'North Nazimabad'),
  ('islamabad', 'f-7', 'F-7'),
  ('islamabad', 'f-10', 'F-10'),
  ('islamabad', 'g-11', 'G-11'),
  ('islamabad', 'dha', 'DHA'),
  ('rawalpindi', 'satellite-town', 'Satellite Town'),
  ('rawalpindi', 'bahria-town', 'Bahria Town'),
  ('faisalabad', 'madina-town', 'Madina Town'),
  ('multan', 'cantt', 'Cantt'),
  ('peshawar', 'hayatabad', 'Hayatabad')
) as a(city_slug, slug, name) on a.city_slug = c.slug
on conflict do nothing;

-- Development users -----------------------------------------------------------
-- The on_auth_user_created trigger creates profiles, user_private and the
-- signup role from raw_user_meta_data.
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change_token_new, email_change
)
select
  '00000000-0000-0000-0000-000000000000', u.id, 'authenticated', 'authenticated', u.email,
  -- Shared LOCAL-ONLY password for the fictional seed accounts (also used by e2e tests).
  extensions.crypt('GharSaathi-dev-2026!', extensions.gen_salt('bf')), now(),
  '{"provider":"email","providers":["email"]}'::jsonb,
  jsonb_build_object('display_name', u.name, 'phone', u.phone, 'signup_role', u.signup_role),
  now(), now(), '', '', '', ''
from (values
  ('a0000000-0000-4000-8000-000000000001'::uuid, 'admin@gharsaathi.test',    'Admin Dev',        '+923000000001', 'customer'),
  ('c0000000-0000-4000-8000-000000000001'::uuid, 'customer@gharsaathi.test', 'Ayesha Customer',  '+923000000002', 'customer'),
  ('b0000000-0000-4000-8000-000000000001'::uuid, 'helper@gharsaathi.test',   'Bilal Helper',     '+923000000003', 'house_helper'),
  ('b0000000-0000-4000-8000-000000000002'::uuid, 'nurse@gharsaathi.test',    'Nadia Nurse',      '+923000000004', 'nurse'),
  ('b0000000-0000-4000-8000-000000000003'::uuid, 'physio@gharsaathi.test',   'Usman Physio',     '+923000000005', 'physiotherapist')
) as u(id, email, name, phone, signup_role);

insert into auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
select u.id::text, u.id,
  jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
  'email', now(), now(), now()
from auth.users u
where u.email like '%@gharsaathi.test';

-- The admin role can never be self-selected, so it is granted here directly.
insert into public.user_roles (user_id, role)
values ('a0000000-0000-4000-8000-000000000001', 'admin');

-- Verified dummy identities ---------------------------------------------------
-- CNIC numbers are obviously fake (00000-…). Document paths point to files that
-- do not exist; the admin UI will show "Could not load document" for them.
with people(uid, legal_name, cnic, area_slug) as (values
  ('c0000000-0000-4000-8000-000000000001'::uuid, 'Ayesha Dummy',  '00000-0000001-1', 'gulberg'),
  ('b0000000-0000-4000-8000-000000000001'::uuid, 'Bilal Dummy',   '00000-0000002-2', 'johar-town'),
  ('b0000000-0000-4000-8000-000000000002'::uuid, 'Nadia Dummy',   '00000-0000003-3', 'model-town'),
  ('b0000000-0000-4000-8000-000000000003'::uuid, 'Usman Dummy',   '00000-0000004-4', 'dha')
),
addr as (
  insert into public.addresses (user_id, label, address_line, area_id, is_primary)
  select p.uid, 'Home', 'House 1, Street 1 (dummy address)', a.id, true
  from people p
  join public.areas a on a.slug = p.area_slug
  join public.cities c on c.id = a.city_id and c.slug = 'lahore'
  returning id, user_id
),
secrets as (
  insert into private.identity_cnic (user_id, cnic_ciphertext, cnic_hmac)
  select p.uid, extensions.pgp_sym_encrypt(p.cnic, private.cnic_key()), private.cnic_hmac(p.cnic)
  from people p
  returning user_id
)
insert into public.identity_verifications (
  user_id, full_legal_name, cnic_masked, cnic_front_path, cnic_back_path, photo_path,
  residential_address_id, consent_given_at, consent_version, status, reviewed_by, reviewed_at
)
select p.uid, p.legal_name, private.mask_cnic(p.cnic),
  p.uid || '/dummy-front.jpg', p.uid || '/dummy-back.jpg', p.uid || '/dummy-photo.jpg',
  addr.id, now(), 'seed', 'verified', 'a0000000-0000-4000-8000-000000000001', now()
from people p join addr on addr.user_id = p.uid;

update public.profiles p
set city_id = c.id
from public.cities c
where c.slug = 'lahore' and p.id in (
  'c0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001',
  'b0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000003');

-- Verified professional credentials for the healthcare providers -------------
-- All values are obviously fake (DUMMY-…); they are NOT real registration numbers.
insert into public.professional_credentials
  (provider_id, credential_type, title, issuing_body, registration_number, document_path, status, reviewed_by, reviewed_at,
   institution, qualification_level, issued_on, specialties, experience_years, verification_method)
values
  ('b0000000-0000-4000-8000-000000000002', 'nursing_degree', 'BSc Nursing (dummy)', null,
   null, 'b0000000-0000-4000-8000-000000000002/dummy-nursing-degree.pdf', 'verified',
   'a0000000-0000-4000-8000-000000000001', now(),
   'Dummy College of Nursing', 'bachelors', '2018-06-30', array['elderly-care', 'wound-care'], 6, null),
  ('b0000000-0000-4000-8000-000000000002', 'nursing_registration', 'Registered Nurse (dummy)', 'PNMC',
   'DUMMY-RN-0001', 'b0000000-0000-4000-8000-000000000002/dummy-registration.pdf', 'verified',
   'a0000000-0000-4000-8000-000000000001', now(),
   null, null, '2018-09-01', '{}', null, 'Seed data only - no real registry check'),
  ('b0000000-0000-4000-8000-000000000003', 'physiotherapy_degree', 'Doctor of Physical Therapy (dummy)', null,
   null, 'b0000000-0000-4000-8000-000000000003/dummy-degree.pdf', 'verified',
   'a0000000-0000-4000-8000-000000000001', now(),
   'Dummy University', 'doctorate', '2019-08-31', array['orthopaedic-rehab', 'post-surgical-rehab'], 5, null);

insert into public.professional_credentials
  (provider_id, credential_type, title, reference_name, reference_phone, reference_relationship, experience_years, status)
values
  ('b0000000-0000-4000-8000-000000000001', 'experience_reference', 'Cook and housekeeper', 'Dummy Employer',
   '+923000000099', 'Former employer', 6, 'pending');

-- Listed providers, services and availability ---------------------------------
update public.provider_profiles set
  is_listed = true,
  headline = case user_id
    when 'b0000000-0000-4000-8000-000000000001' then 'Experienced cook and housekeeper'
    when 'b0000000-0000-4000-8000-000000000002' then 'Registered nurse for home care'
    else 'Home physiotherapy and rehabilitation' end,
  years_experience = case user_id
    when 'b0000000-0000-4000-8000-000000000001' then 6
    when 'b0000000-0000-4000-8000-000000000002' then 8
    else 5 end,
  languages = array['Urdu', 'English', 'Punjabi'],
  accepts_live_in = (user_id = 'b0000000-0000-4000-8000-000000000001'),
  accepts_permanent = (user_id = 'b0000000-0000-4000-8000-000000000001')
where user_id in ('b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002',
                  'b0000000-0000-4000-8000-000000000003');

insert into public.provider_services
  (provider_id, category_id, title, description, engagement_type, pricing_unit, price_pkr, session_minutes)
select s.provider_id, c.id, s.title, s.description, s.engagement::public.engagement_type,
       s.unit::public.pricing_unit, s.price, s.minutes
from (values
  ('b0000000-0000-4000-8000-000000000001'::uuid, 'cooking',  'Home cooking', 'Pakistani and continental meals.', 'one_time', 'hourly', 800, null::smallint),
  ('b0000000-0000-4000-8000-000000000001'::uuid, 'cleaning', 'Full house cleaning', 'Up to 5 marla, includes kitchen.', 'one_time', 'fixed', 3500, 240::smallint),
  ('b0000000-0000-4000-8000-000000000001'::uuid, 'laundry',  'Laundry and ironing', null, 'one_time', 'daily', 2500, null),
  ('b0000000-0000-4000-8000-000000000001'::uuid, 'cleaning', 'Live-in housekeeper', 'Cooking, cleaning and laundry.', 'live_in', 'monthly', 45000, null),
  ('b0000000-0000-4000-8000-000000000001'::uuid, 'cooking',  'Part-time cook', 'Lunch and dinner, six days a week.', 'part_time', 'monthly', 25000, null),
  ('b0000000-0000-4000-8000-000000000002'::uuid, 'nursing',  'Home nursing visit', 'Vitals, injections, wound dressing.', 'one_time', 'per_session', 3000, 60::smallint),
  ('b0000000-0000-4000-8000-000000000002'::uuid, 'elderly-assistance', 'Elderly day care', null, 'one_time', 'daily', 4000, null),
  ('b0000000-0000-4000-8000-000000000003'::uuid, 'physiotherapy', 'Physiotherapy session', 'Post-surgery and stroke rehabilitation.', 'one_time', 'per_session', 3500, 45::smallint)
) as s(provider_id, slug, title, description, engagement, unit, price, minutes)
join public.service_categories c on c.slug = s.slug;

-- A rehabilitation package (6 sessions, booked together).
insert into public.provider_services (provider_id, category_id, title, description, engagement_type, pricing_unit,
                                      price_pkr, session_minutes, package_sessions)
select 'b0000000-0000-4000-8000-000000000003', id, 'Knee rehabilitation package',
       'Six home sessions after knee surgery (dummy listing).', 'one_time', 'package', 18000, 45, 6
from public.service_categories where slug = 'physiotherapy';

-- Monday–Saturday, 09:00–18:00 local time.
insert into public.availability (provider_id, weekday, start_time, end_time)
select p, d, '09:00', '18:00'
from unnest(array['b0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000002',
                  'b0000000-0000-4000-8000-000000000003']::uuid[]) p,
     generate_series(1, 6) d;
