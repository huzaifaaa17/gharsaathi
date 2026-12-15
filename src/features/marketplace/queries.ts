import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createPublicClient, avatarUrl } from "@/lib/supabase/public";
import { createClient } from "@/lib/supabase/server";
import type { AppRole } from "@/lib/auth/roles";
import type { EngagementType, PricingUnit } from "@/features/services/labels";
import { getPublicCredentials, type PublicCredential } from "@/features/credentials/queries";
import type { SectionSlug } from "./search";
import { parseFilters, toSearchArgs, type Filters } from "./search";
import { throwSupabaseError } from "@/lib/supabase/errors";

export type ProviderCard = {
  id: string;
  name: string;
  avatarUrl: string | null;
  cityName: string | null;
  areaName: string | null;
  headline: string;
  yearsExperience: number;
  ratingAvg: number;
  ratingCount: number;
  roles: AppRole[];
  serviceSlugs: string[];
  minPrice: number | null;
  minPriceUnit: PricingUnit | null;
  identityVerified: boolean;
  policeVerified: boolean;
  qualified: boolean;
  acceptsLiveIn: boolean;
  acceptsPermanent: boolean;
};

/** Public search. Runs as the anonymous role: only public, verified providers. */
export async function searchProviders(section: SectionSlug | null, filters: Filters): Promise<{ results: ProviderCard[]; total: number }> {
  const { data, error } = await createPublicClient().rpc("search_providers", toSearchArgs(section, filters));
  if (error) throwSupabaseError(error);
  const rows = data ?? [];
  return {
    total: Number(rows[0]?.total_count ?? 0),
    results: rows.map((r) => ({
      id: r.provider_id,
      name: r.display_name,
      avatarUrl: avatarUrl(r.avatar_path),
      cityName: r.city_name,
      areaName: r.area_name,
      headline: r.headline,
      yearsExperience: r.years_experience,
      ratingAvg: Number(r.rating_avg),
      ratingCount: r.rating_count,
      roles: r.roles as AppRole[],
      serviceSlugs: r.category_slugs,
      minPrice: r.min_price_pkr,
      minPriceUnit: r.min_price_unit,
      identityVerified: r.identity_verified,
      policeVerified: r.police_verified,
      qualified: r.qualified,
      acceptsLiveIn: r.accepts_live_in,
      acceptsPermanent: r.accepts_permanent,
    })),
  };
}

export type PublicService = {
  id: string;
  categoryId: number;
  categorySlug: string;
  categoryName: string;
  isHealthcare: boolean;
  title: string;
  description: string | null;
  engagementType: EngagementType;
  pricingUnit: PricingUnit;
  pricePkr: number;
  sessionMinutes: number | null;
  packageSessions: number | null;
};

export type PublicReview = { id: string; rating: number; comment: string | null; createdAt: string; reply: string | null; repliedAt: string | null };

export type PublicProvider = {
  id: string;
  name: string;
  avatarUrl: string | null;
  cityName: string | null;
  areaName: string | null;
  headline: string;
  bio: string | null;
  yearsExperience: number;
  languages: string[];
  gender: string | null;
  acceptsLiveIn: boolean;
  acceptsPermanent: boolean;
  ratingAvg: number;
  ratingCount: number;
  services: PublicService[];
  weekly: { weekday: number; startTime: string; endTime: string }[];
  badges: { identityVerified: boolean; policeVerified: boolean; verifiedCredentials: string[] };
  credentials: PublicCredential[];
  reviews: PublicReview[];
};

/**
 * Everything shown on a public provider page. Uses the anonymous client, so
 * RLS returns nothing for providers who are unlisted, unverified or
 * suspended: those pages 404. No address, CNIC, contact or document data is
 * selected (and anon has no access to it anyway).
 */
/**
 * Best-rated public providers for the home page. Real search results (only
 * listed, identity-verified providers, healthcare only with approved
 * qualifications), cached briefly; admin and listing changes expire the tag.
 */
export async function getFeaturedProviders(limit = 6): Promise<ProviderCard[]> {
  "use cache";
  cacheLife("minutes");
  cacheTag("featured-providers");
  const { results } = await searchProviders(null, parseFilters({ sort: "rating" }));
  return results.slice(0, limit);
}

/**
 * Why a provider profile is not public: "suspended" or "deleted", or null
 * (unknown id, unlisted, or not a provider). Status only, never dates or reasons.
 */
export async function getProviderAccountStatus(id: string): Promise<"suspended" | "deleted" | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await createPublicClient().rpc("get_account_status", { p_user_id: id });
  return data === "suspended" || data === "deleted" ? data : null;
}

export async function getPublicProvider(id: string): Promise<PublicProvider | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = createPublicClient();
  const [{ data: profile }, { data: pp }] = await Promise.all([
    supabase.from("profiles").select("display_name, avatar_path, area_name, cities(name)").eq("id", id).maybeSingle(),
    supabase
      .from("provider_profiles")
      .select("headline, bio, years_experience, languages, gender, accepts_live_in, accepts_permanent, rating_avg, rating_count")
      .eq("user_id", id)
      .maybeSingle(),
  ]);
  if (!profile || !pp) return null;

  const [{ data: services }, { data: weekly }, { data: badges }, { data: reviews }, credentials] = await Promise.all([
    supabase
      .from("provider_services")
      .select("id, category_id, title, description, engagement_type, pricing_unit, price_pkr, session_minutes, package_sessions, service_categories(slug, name, is_healthcare, sort_order)")
      .eq("provider_id", id)
      .order("price_pkr"),
    supabase.from("availability").select("weekday, start_time, end_time").eq("provider_id", id).order("weekday").order("start_time"),
    supabase.rpc("get_provider_badges", { p_provider_id: id }),
    supabase
      .from("reviews")
      .select("id, rating, comment, created_at, provider_reply, provider_replied_at")
      .eq("provider_id", id)
      .eq("is_hidden", false)
      .order("created_at", { ascending: false })
      .limit(20),
    getPublicCredentials(id),
  ]);
  const badge = badges?.[0];

  const svc = (services ?? []).map<PublicService>((s) => ({
    id: s.id,
    categoryId: s.category_id,
    categorySlug: s.service_categories?.slug ?? "",
    categoryName: s.service_categories?.name ?? "",
    isHealthcare: s.service_categories?.is_healthcare ?? false,
    title: s.title,
    description: s.description,
    engagementType: s.engagement_type,
    pricingUnit: s.pricing_unit,
    pricePkr: s.price_pkr,
    sessionMinutes: s.session_minutes,
    packageSessions: s.package_sessions,
  }));

  return {
    id,
    name: profile.display_name,
    avatarUrl: avatarUrl(profile.avatar_path),
    cityName: profile.cities?.name ?? null,
    areaName: profile.area_name,
    headline: pp.headline,
    bio: pp.bio,
    yearsExperience: pp.years_experience,
    languages: pp.languages,
    gender: pp.gender,
    acceptsLiveIn: pp.accepts_live_in,
    acceptsPermanent: pp.accepts_permanent,
    ratingAvg: Number(pp.rating_avg),
    ratingCount: pp.rating_count,
    services: svc,
    weekly: (weekly ?? []).map((w) => ({ weekday: w.weekday, startTime: w.start_time, endTime: w.end_time })),
    badges: {
      identityVerified: badge?.identity_verified ?? false,
      policeVerified: badge?.police_verified ?? false,
      verifiedCredentials: badge?.verified_credentials ?? [],
    },
    credentials,
    reviews: (reviews ?? []).map((r) => ({ id: r.id, rating: r.rating, comment: r.comment, createdAt: r.created_at, reply: r.provider_reply, repliedAt: r.provider_replied_at })),
  };
}

/** Whether the signed-in customer has saved this provider. */
export async function isFavourite(providerId: string, userId: string | null): Promise<boolean> {
  if (!userId) return false;
  const supabase = await createClient();
  const { count } = await supabase
    .from("favourites")
    .select("provider_id", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("provider_id", providerId);
  return (count ?? 0) > 0;
}
