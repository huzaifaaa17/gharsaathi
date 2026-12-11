-- =============================================================================
-- 16. Marketplace search and public provider location.
--
--   * profiles.area_name: the typed town shown as a provider's GENERAL
--     location (never the home address, which stays in addresses).
--   * search_providers(): one SECURITY DEFINER search over PUBLIC providers
--     only (listed + identity-verified + active). It returns display-safe
--     fields and verification BOOLEANS; never CNIC data, addresses, documents,
--     registration numbers or contact details. Prices come only from services
--     that pass the listing gate right now, so an unverified nurse can never
--     appear with a nursing price.
-- =============================================================================

alter table public.profiles
  add column area_name text check (char_length(area_name) between 2 and 80 and area_name = btrim(area_name));
grant select (area_name) on public.profiles to anon, authenticated;
grant update (area_name) on public.profiles to authenticated;

create function private.normalize_profile_area()
returns trigger
language plpgsql set search_path = ''
as $$
begin
  if new.area_name is not null then
    new.area_name := nullif(regexp_replace(btrim(new.area_name), '\s+', ' ', 'g'), '');
  end if;
  return new;
end;
$$;
revoke all on function private.normalize_profile_area() from public, anon, authenticated;

create trigger profiles_normalize_area
  before insert or update of area_name on public.profiles
  for each row execute function private.normalize_profile_area();

-- Backfill from the old fixed area list (no data is removed).
update public.profiles p set area_name = a.name
from public.areas a
where a.id = p.area_id and p.area_name is null;

-- -----------------------------------------------------------------------------
-- Search
-- p_section: 'house_helper' | 'nurse' | 'physiotherapist' | 'elderly_care' | null
-- p_sort:    'rating' (default) | 'price' | 'experience'
-- -----------------------------------------------------------------------------
create function public.search_providers(
  p_section          text default null,
  p_city_id          smallint default null,
  p_area             text default null,
  p_category_slug    text default null,
  p_pricing_unit     public.pricing_unit default null,
  p_min_price        integer default null,
  p_max_price        integer default null,
  p_min_experience   smallint default null,
  p_police_verified  boolean default null,
  p_qualified        boolean default null,
  p_min_rating       numeric default null,
  p_available_at     timestamptz default null,
  p_duration_minutes integer default 60,
  p_live_in          boolean default null,
  p_permanent        boolean default null,
  p_sort             text default 'rating',
  p_limit            integer default 20,
  p_offset           integer default 0
)
returns table (
  provider_id         uuid,
  display_name        text,
  avatar_path         text,
  city_name           text,
  area_name           text,
  headline            text,
  years_experience    smallint,
  rating_avg          numeric,
  rating_count        integer,
  roles               public.app_role[],
  category_slugs      text[],
  min_price_pkr       integer,
  min_price_unit      public.pricing_unit,
  identity_verified   boolean,
  police_verified     boolean,
  qualified           boolean,
  accepts_live_in     boolean,
  accepts_permanent   boolean,
  total_count         bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_section is not null and p_section not in ('house_helper', 'nurse', 'physiotherapist', 'elderly_care') then
    raise exception 'Unknown marketplace section' using errcode = '22023';
  end if;
  if p_sort not in ('rating', 'price', 'experience') then
    raise exception 'Unknown sort order' using errcode = '22023';
  end if;
  if p_available_at is not null and (p_duration_minutes is null or p_duration_minutes not between 15 and 1440) then
    raise exception 'Duration must be between 15 minutes and 24 hours' using errcode = '22023';
  end if;

  return query
  with pub as (
    select pp.user_id, pp.headline, pp.years_experience, pp.rating_avg, pp.rating_count,
           pp.accepts_live_in, pp.accepts_permanent, p.display_name, p.avatar_path, p.city_id, p.area_name
    from public.provider_profiles pp
    join public.profiles p on p.id = pp.user_id
    where private.is_provider_public(pp.user_id)
  ),
  svc as (
    select s.provider_id, s.price_pkr, s.pricing_unit, c.slug
    from public.provider_services s
    join public.service_categories c on c.id = s.category_id
    where s.is_active and private.can_offer_category(s.provider_id, s.category_id)
  ),
  creds as (
    select cr.provider_id, bool_or(true) as qualified,
           array_agg(distinct sp) filter (where sp is not null) as specialties
    from public.professional_credentials cr
    left join lateral unnest(cr.specialties) sp on true
    where cr.status = 'verified' and (cr.expires_on is null or cr.expires_on >= private.karachi_today())
      and cr.credential_type in ('nursing_degree', 'nursing_registration', 'physiotherapy_degree', 'physiotherapy_registration')
    group by cr.provider_id
  ),
  rows as (
    select pub.*,
           array(select ur.role from public.user_roles ur
                 where ur.user_id = pub.user_id and ur.role in ('house_helper', 'nurse', 'physiotherapist')
                 order by ur.role) as roles,
           array(select distinct svc.slug from svc where svc.provider_id = pub.user_id order by 1) as slugs,
           (select min(svc.price_pkr) from svc
            where svc.provider_id = pub.user_id
              and (p_pricing_unit is null or svc.pricing_unit = p_pricing_unit)
              and (p_category_slug is null or svc.slug = p_category_slug)) as min_price,
           (select svc.pricing_unit from svc
            where svc.provider_id = pub.user_id
              and (p_pricing_unit is null or svc.pricing_unit = p_pricing_unit)
              and (p_category_slug is null or svc.slug = p_category_slug)
            order by svc.price_pkr limit 1) as min_unit,
           private.is_police_verified(pub.user_id) as police,
           coalesce(creds.qualified, false) as qualified,
           coalesce(creds.specialties, '{}') as specialties
    from pub
    left join creds on creds.provider_id = pub.user_id
  )
  select r.user_id, r.display_name, r.avatar_path, ci.name, r.area_name, r.headline, r.years_experience,
         r.rating_avg, r.rating_count, r.roles, r.slugs, r.min_price, r.min_unit,
         true, r.police, r.qualified, r.accepts_live_in, r.accepts_permanent, count(*) over ()
  from rows r
  left join public.cities ci on ci.id = r.city_id
  where cardinality(r.slugs) > 0
    and (p_section is null
         or (p_section = 'house_helper' and 'house_helper' = any (r.roles))
         or (p_section = 'nurse' and 'nurse' = any (r.roles) and 'nursing' = any (r.slugs))
         or (p_section = 'physiotherapist' and 'physiotherapist' = any (r.roles) and 'physiotherapy' = any (r.slugs))
         or (p_section = 'elderly_care' and ('elderly-assistance' = any (r.slugs)
                                             or r.specialties && array['elderly-care', 'geriatric-rehab'])))
    and (p_city_id is null or r.city_id = p_city_id)
    and (p_area is null or btrim(p_area) = '' or r.area_name ilike '%' || btrim(p_area) || '%')
    and (p_category_slug is null or p_category_slug = any (r.slugs))
    and (p_pricing_unit is null or r.min_price is not null)
    and (p_min_price is null or r.min_price >= p_min_price)
    and (p_max_price is null or r.min_price <= p_max_price)
    and (p_min_experience is null or r.years_experience >= p_min_experience)
    and (p_police_verified is not true or r.police)
    and (p_qualified is not true or r.qualified)
    and (p_min_rating is null or (r.rating_count > 0 and r.rating_avg >= p_min_rating))
    and (p_live_in is not true or r.accepts_live_in)
    and (p_permanent is not true or r.accepts_permanent)
    and (p_available_at is null or (
          p_available_at > now()
          and private.within_availability(r.user_id, p_available_at, p_available_at + make_interval(mins => p_duration_minutes))
          and not private.overlaps_time_off(r.user_id, tstzrange(p_available_at, p_available_at + make_interval(mins => p_duration_minutes), '[)'))
          and not private.range_conflicts(r.user_id, p_available_at, p_available_at + make_interval(mins => p_duration_minutes))))
  order by
    case when p_sort = 'price' then r.min_price end asc nulls last,
    case when p_sort = 'experience' then r.years_experience end desc,
    r.rating_avg desc, r.rating_count desc, r.display_name
  limit least(greatest(coalesce(p_limit, 20), 1), 50) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;
revoke all on function public.search_providers(text, smallint, text, text, public.pricing_unit, integer, integer, smallint,
  boolean, boolean, numeric, timestamptz, integer, boolean, boolean, text, integer, integer) from public;
grant execute on function public.search_providers(text, smallint, text, text, public.pricing_unit, integer, integer, smallint,
  boolean, boolean, numeric, timestamptz, integer, boolean, boolean, text, integer, integer) to anon, authenticated;
