"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/session";
import { PROVIDER_ROLES } from "@/lib/auth/roles";
import {
  adminPoliceRequestSchema,
  adminPoliceReviewSchema,
  policeApplicationSchema,
  submitPoliceEvidenceSchema,
  type AdminPoliceRequestInput,
  type AdminPoliceReviewInput,
  type PoliceApplicationInput,
  type SubmitPoliceEvidenceInput,
} from "./schemas";

export type PoliceActionResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string[] | undefined> };

type DbError = { code?: string; message: string };

/** Database messages for 22023 are written by us and safe to show; others are mapped. */
function mapError(error: DbError): PoliceActionResult {
  switch (error.code) {
    case "55000":
      return { ok: false, error: "That step is not available right now. Reload the page to see the current status." };
    case "22023":
      return { ok: false, error: error.message };
    case "42501":
      return { ok: false, error: "You are not allowed to do this, or the document is not yours." };
    case "P0002":
      return { ok: false, error: "No police verification was found for this provider." };
    default:
      return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const invalid = (fieldErrors: Record<string, string[] | undefined>): PoliceActionResult => ({
  ok: false,
  error: "Please fix the highlighted fields.",
  fieldErrors,
});

function refreshProviderPages() {
  revalidatePath("/account/police");
  revalidatePath("/onboarding");
}

function refreshAdminPages(providerId: string) {
  revalidatePath("/admin/verifications/police");
  revalidatePath(`/admin/verifications/police/${providerId}`);
}

// ---- Provider -------------------------------------------------------------------------

export async function startPoliceVerificationAction(): Promise<PoliceActionResult> {
  await requireRole(PROVIDER_ROLES);
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_police_verification");
  if (error) return mapError(error);
  refreshProviderPages();
  return { ok: true };
}

export async function filePoliceApplicationAction(input: PoliceApplicationInput): Promise<PoliceActionResult> {
  await requireRole(PROVIDER_ROLES);
  const parsed = policeApplicationSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const d = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_police_application_filed", {
    p_authority: d.authority,
    p_district: d.district,
    p_application_reference: d.applicationReference,
    p_applied_on: d.appliedOn,
  });
  if (error) return mapError(error);
  refreshProviderPages();
  return { ok: true };
}

export async function submitPoliceEvidenceAction(input: SubmitPoliceEvidenceInput): Promise<PoliceActionResult> {
  const user = await requireRole(PROVIDER_ROLES);
  const parsed = submitPoliceEvidenceSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const d = parsed.data;
  // Defence in depth: the database re-checks ownership of the upload.
  if (!d.documentPath.startsWith(`${user.id}/`)) return { ok: false, error: "Invalid document." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_police_evidence", {
    p_authority: d.authority,
    p_district: d.district,
    p_reference_number: d.referenceNumber,
    p_verified_on: d.verifiedOn,
    // Nullable in SQL (no default), so the generator types it as required string.
    p_expires_on: (d.expiresOn ?? null) as string,
    p_document_path: d.documentPath,
  });
  if (error) return mapError(error);
  refreshProviderPages();
  return { ok: true };
}

// ---- Admin --------------------------------------------------------------------------------

export async function reviewPoliceVerificationAction(input: AdminPoliceReviewInput): Promise<PoliceActionResult> {
  await requireRole(["admin"]);
  const parsed = adminPoliceReviewSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const d = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_review_police_verification", {
    p_provider_id: d.providerId,
    p_decision: d.decision,
    p_confirmation_method: d.decision === "completed" ? d.confirmationMethod : undefined,
    p_rejection_reason: d.decision === "rejected" ? d.rejectionReason : undefined,
    p_note: d.note || undefined,
    p_expires_on: d.decision === "completed" ? d.expiresOn : undefined,
  });
  if (error) return mapError(error);
  refreshAdminPages(d.providerId);
  return { ok: true };
}

export async function requestPoliceVerificationAction(input: AdminPoliceRequestInput): Promise<PoliceActionResult> {
  await requireRole(["admin"]);
  const parsed = adminPoliceRequestSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_request_police_verification", {
    p_provider_id: parsed.data.providerId,
    p_note: parsed.data.note || undefined,
  });
  if (error) return mapError(error);
  refreshAdminPages(parsed.data.providerId);
  return { ok: true };
}
