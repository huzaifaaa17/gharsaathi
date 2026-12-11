import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createPublicClient } from "@/lib/supabase/public";
import { requireUser } from "@/lib/auth/session";
import type { AppRole } from "@/lib/auth/roles";
import type { EngagementType, PricingUnit } from "./labels";
import { throwSupabaseError } from "@/lib/supabase/errors";

export type ServiceCategory = {
  id: number;
  slug: string;
  name: string;
  description: string | null;
  allowedRoles: AppRole[];
  isHealthcare: boolean;
  requiredCredentials: string[];
  allowedEngagements: EngagementType[];
  allowedPricing: PricingUnit[];
};

export type MyService = {
  id: string;
  categoryId: number;
  categorySlug: string;
  categoryName: string;
  title: string;
  description: string | null;
  engagementType: EngagementType;
  pricingUnit: PricingUnit;
  pricePkr: number;
  sessionMinutes: number | null;
  packageSessions: number | null;
  isActive: boolean;
};

/** Public service catalogue (cached). */
export async function getServiceCategories(): Promise<ServiceCategory[]> {
  "use cache";
  cacheLife("hours");
  cacheTag("service-categories");
  const { data, error } = await createPublicClient()
    .from("service_categories")
    .select("id, slug, name, description, allowed_roles, is_healthcare, required_credentials, allowed_engagements, allowed_pricing")
    .eq("is_active", true)
    .order("sort_order");
  if (error) throwSupabaseError(error);
  return (data ?? []).map((c) => ({
    id: c.id,
    slug: c.slug,
    name: c.name,
    description: c.description,
    allowedRoles: c.allowed_roles as AppRole[],
    isHealthcare: c.is_healthcare,
    requiredCredentials: c.required_credentials,
    allowedEngagements: c.allowed_engagements,
    allowedPricing: c.allowed_pricing,
  }));
}

export async function getMyServices(): Promise<MyService[]> {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from("provider_services")
    .select("id, category_id, title, description, engagement_type, pricing_unit, price_pkr, session_minutes, package_sessions, is_active, service_categories(slug, name)")
    .eq("provider_id", user.id)
    .order("created_at");
  return (data ?? []).map((s) => ({
    id: s.id,
    categoryId: s.category_id,
    categorySlug: s.service_categories?.slug ?? "",
    categoryName: s.service_categories?.name ?? "",
    title: s.title,
    description: s.description,
    engagementType: s.engagement_type,
    pricingUnit: s.pricing_unit,
    pricePkr: s.price_pkr,
    sessionMinutes: s.session_minutes,
    packageSessions: s.package_sessions,
    isActive: s.is_active,
  }));
}
