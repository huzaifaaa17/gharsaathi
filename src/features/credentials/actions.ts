"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/session";
import { PROVIDER_ROLES } from "@/lib/auth/roles";
import {
  adminCredentialReviewSchema,
  submitCredentialSchema,
  type AdminCredentialReviewInput,
  type SubmitCredentialInput,
} from "./schemas";

export type CredentialActionResult =
  | { ok: true }
  | { ok: false; error: string; fieldErrors?: Record<string, string[] | undefined> };

type DbError = { code?: string; message: string };

/** 22023 messages are written by our database functions for people to read; others are mapped. */
function mapError(error: DbError): CredentialActionResult {
  switch (error.code) {
    case "22023":
      return { ok: false, error: error.message.startsWith("Document ") ? "An uploaded file was not found. Please upload it again." : error.message };
    case "42501":
      return { ok: false, error: "You are not allowed to do this, or a document is not yours." };
    case "55000":
      return { ok: false, error: "This credential is not in a state that allows that. Reload the page to see its current status." };
    case "P0002":
      return { ok: false, error: "Credential not found." };
    case "23514":
      return { ok: false, error: "Some required details are missing for this credential type." };
    default:
      return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const invalid = (fieldErrors: Record<string, string[] | undefined>): CredentialActionResult => ({
  ok: false,
  error: "Please fix the highlighted fields.",
  fieldErrors,
});

/**
 * Submits (or, with credentialId, resubmits) a credential for MANUAL review.
 * It is always stored as pending; only an admin can approve it. The database
 * decides which types each role may submit and that every document is theirs.
 */
export async function submitCredentialAction(input: SubmitCredentialInput): Promise<CredentialActionResult> {
  const user = await requireRole(PROVIDER_ROLES);
  const parsed = submitCredentialSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const d = parsed.data;
  const paths = [d.documentPath, ...d.supportingDocumentPaths].filter((p): p is string => !!p);
  if (paths.some((p) => !p.startsWith(`${user.id}/`))) return { ok: false, error: "Invalid document." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_professional_credential", {
    p_credential_type: d.credentialType,
    p_title: d.title,
    p_issuing_body: d.issuingBody,
    p_registration_number: d.registrationNumber,
    p_issued_on: d.issuedOn,
    p_expires_on: d.expiresOn,
    p_reference_name: d.referenceName,
    p_reference_phone: d.referencePhone,
    p_reference_relationship: d.referenceRelationship,
    p_experience_years: d.experienceYears,
    p_document_path: d.documentPath,
    p_institution: d.institution,
    p_qualification_level: d.qualificationLevel,
    p_specialties: d.specialties,
    p_supporting_document_paths: d.supportingDocumentPaths,
    p_credential_id: d.credentialId,
  });
  if (error) return mapError(error);

  revalidatePath("/account/credentials");
  revalidatePath("/onboarding");
  return { ok: true };
}

export async function reviewCredentialAction(input: AdminCredentialReviewInput): Promise<CredentialActionResult> {
  await requireRole(["admin"]);
  const parsed = adminCredentialReviewSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const d = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_review_credential", {
    p_credential_id: d.credentialId,
    p_decision: d.decision,
    p_note: d.note || undefined,
    p_verification_method: d.decision === "verified" ? d.verificationMethod || undefined : undefined,
  });
  if (error) return mapError(error);

  revalidatePath("/admin/verifications/credentials");
  revalidatePath(`/admin/verifications/credentials/${d.credentialId}`);
  return { ok: true };
}
