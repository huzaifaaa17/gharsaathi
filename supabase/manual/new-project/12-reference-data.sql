-- GharSaathi NEW PROJECT setup, file 12 of 12: reference data (cities and areas only).
-- No people, no test accounts. Safe to re-run (on conflict do nothing).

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
