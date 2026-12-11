"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole, requireUser } from "@/lib/auth/session";
import { CONSENT_VERSION, reviewSchema, submitIdentitySchema, type ReviewInput, type SubmitIdentityInput } from "./schemas";

export type ActionResult = { ok: true } | { ok: false; error: string; fieldErrors?: Record<string, string[] | undefined> };

/** Maps Postgres error codes raised by the RPCs to user-facing messages. */
function mapDbError(code: string | undefined, message: string): string {
  switch (code) {
    case "23505":
      return "This CNIC is already linked to another account. Contact support if this is a mistake.";
    case "55000":
      return "Your verification is already submitted or approved.";
    case "42501":
      return "You do not have permission to do this.";
    case "23514":
    case "22023":
      return message.includes("consent") ? "You must give consent to continue." : "Some details are invalid. Please check and try again.";
    default:
      return "Something went wrong. Please try again.";
  }
}

export async function submitIdentityAction(input: SubmitIdentityInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = submitIdentitySchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: parsed.error.flatten().fieldErrors };
  }
  const d = parsed.data;

  // Defence in depth: the RPC re-checks this, but fail fast with a clear message.
  for (const p of [d.cnicFrontPath, d.cnicBackPath, d.photoPath]) {
    if (!p.startsWith(`${user.id}/`)) return { ok: false, error: "Invalid document." };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_identity_verification", {
    p_full_legal_name: d.fullLegalName,
    p_cnic_number: d.cnicNumber,
    p_cnic_front_path: d.cnicFrontPath,
    p_cnic_back_path: d.cnicBackPath,
    p_photo_path: d.photoPath,
    p_address_line: d.addressLine,
    p_city_id: d.cityId,
    p_area_name: d.areaName,
    p_landmark: d.landmark,
    p_consent: d.consent,
    p_consent_version: CONSENT_VERSION,
  });
  if (error) return { ok: false, error: mapDbError(error.code, error.message) };

  revalidatePath("/account/verification");
  revalidatePath("/dashboard");
  return { ok: true };
}

export async function reviewIdentityAction(input: ReviewInput): Promise<ActionResult> {
  await requireRole(["admin"]);
  const parsed = reviewSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Please fix the highlighted fields.", fieldErrors: parsed.error.flatten().fieldErrors };
  }

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_review_identity", {
    p_user_id: parsed.data.userId,
    p_decision: parsed.data.decision,
    p_note: parsed.data.note || undefined,
    p_reason: parsed.data.decision === "verified" ? undefined : parsed.data.reason,
  });
  if (error) {
    if (error.code === "55000") return { ok: false, error: "This submission has already been reviewed." };
    return { ok: false, error: mapDbError(error.code, error.message) };
  }

  revalidatePath("/admin/verifications/identity");
  revalidatePath("/admin");
  return { ok: true };
}
