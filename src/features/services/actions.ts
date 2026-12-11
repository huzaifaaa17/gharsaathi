"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/session";
import { PROVIDER_ROLES } from "@/lib/auth/roles";
import { dbFailure, failure, invalid, type ActionResult } from "@/lib/action-result";
import { serviceSchema, type ServiceInput } from "./schemas";

const SERVICE_ERRORS = {
  GS002:
    "You cannot offer this service yet. Healthcare services need your required qualifications and registration approved by GharSaathi staff first, and every service needs a verified identity.",
  "23514": "Some details do not fit this kind of service (check the price type and session length).",
};

const refresh = () => {
  revalidatePath("/provider", "layout");
  revalidatePath("/find", "layout");
};

/**
 * Creates or updates one of the provider's services. RLS limits writes to the
 * owner; database triggers decide whether the provider may offer the category
 * (verified identity, matching role and, for healthcare, approved credentials).
 */
export async function saveServiceAction(input: ServiceInput): Promise<ActionResult> {
  const user = await requireRole(PROVIDER_ROLES);
  const parsed = serviceSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const d = parsed.data;
  const row = {
    category_id: d.categoryId,
    title: d.title,
    description: d.description || null,
    engagement_type: d.engagementType,
    pricing_unit: d.pricingUnit,
    price_pkr: d.pricePkr,
    session_minutes: d.sessionMinutes,
    package_sessions: d.packageSessions,
  };
  const supabase = await createClient();
  if (d.id) {
    const { error, count } = await supabase
      .from("provider_services")
      .update(row, { count: "exact" })
      .eq("id", d.id)
      .eq("provider_id", user.id);
    if (error) return dbFailure(error, SERVICE_ERRORS);
    if (!count) return failure("Service not found.");
  } else {
    const { count } = await supabase.from("provider_services").select("id", { count: "exact", head: true }).eq("provider_id", user.id);
    if ((count ?? 0) >= 30) return failure("You can list at most 30 services.");
    const { error } = await supabase.from("provider_services").insert({ ...row, provider_id: user.id, is_active: true });
    if (error) return dbFailure(error, SERVICE_ERRORS);
  }
  refresh();
  return { ok: true };
}

export async function setServiceActiveAction(serviceId: string, active: boolean): Promise<ActionResult> {
  const user = await requireRole(PROVIDER_ROLES);
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("provider_services")
    .update({ is_active: active }, { count: "exact" })
    .eq("id", serviceId)
    .eq("provider_id", user.id);
  if (error) return dbFailure(error, SERVICE_ERRORS);
  if (!count) return failure("Service not found.");
  refresh();
  return { ok: true };
}

/** Services with bookings are kept for the record (FK); they can be paused instead. */
export async function deleteServiceAction(serviceId: string): Promise<ActionResult> {
  const user = await requireRole(PROVIDER_ROLES);
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("provider_services")
    .delete({ count: "exact" })
    .eq("id", serviceId)
    .eq("provider_id", user.id);
  if (error) return dbFailure(error, { "23503": "This service has bookings, so it is kept. Pause it instead." });
  if (!count) return failure("Service not found.");
  refresh();
  return { ok: true };
}
