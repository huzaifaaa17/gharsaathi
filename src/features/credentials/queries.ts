import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { requireRole, requireUser } from "@/lib/auth/session";
import type { VerificationStatus } from "@/features/verification/status";
import type { CredentialType } from "@/features/onboarding/status";
import type { QualificationLevel } from "./schemas";

export type Specialty = { slug: string; role: "nurse" | "physiotherapist"; name: string };

/** Controlled specialty list (public reference data). */
export const getSpecialties = cache(async (): Promise<Specialty[]> => {
  const supabase = await createClient();
  const { data } = await supabase.from("healthcare_specialties").select("slug, role, name").order("sort_order");
  return (data ?? []).map((s) => ({ slug: s.slug, role: s.role as Specialty["role"], name: s.name }));
});

export type MyCredential = {
  id: string;
  type: CredentialType;
  title: string;
  status: VerificationStatus;
  submittedAt: string;
  submissionCount: number;
  institution: string | null;
  qualificationLevel: QualificationLevel | null;
  issuingBody: string | null;
  registrationNumber: string | null;
  issuedOn: string | null;
  expiresOn: string | null;
  specialties: string[];
  experienceYears: number | null;
  referenceName: string | null;
  referencePhone: string | null;
  referenceRelationship: string | null;
  supportingCount: number;
  reviewNote: string | null;
};

const MINE =
  "id, credential_type, title, status, submitted_at, submission_count, institution, qualification_level, issuing_body, registration_number, issued_on, expires_on, specialties, experience_years, reference_name, reference_phone, reference_relationship, supporting_document_paths, review_note";

/** The signed-in provider's own credentials (RLS: owner or admin only). */
export async function getMyCredentials(): Promise<MyCredential[]> {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from("professional_credentials")
    .select(MINE)
    .eq("provider_id", user.id)
    .order("submitted_at", { ascending: false });
  return (data ?? []).map((c) => ({
    id: c.id,
    type: c.credential_type,
    title: c.title,
    status: c.status as VerificationStatus,
    submittedAt: c.submitted_at,
    submissionCount: c.submission_count,
    institution: c.institution,
    qualificationLevel: c.qualification_level,
    issuingBody: c.issuing_body,
    registrationNumber: c.registration_number,
    issuedOn: c.issued_on,
    expiresOn: c.expires_on,
    specialties: c.specialties,
    experienceYears: c.experience_years,
    referenceName: c.reference_name,
    referencePhone: c.reference_phone,
    referenceRelationship: c.reference_relationship,
    supportingCount: c.supporting_document_paths.length,
    reviewNote: c.review_note,
  }));
}

export type PublicCredential = {
  type: CredentialType;
  title: string;
  qualificationLevel: QualificationLevel | null;
  institution: string | null;
  issuingBody: string | null;
  completedYear: number | null;
  specialties: string[];
  experienceYears: number | null;
};

/**
 * What customers may see: approved, unexpired credentials only. The database
 * function never returns registration numbers, documents, notes or reviewers.
 */
export async function getPublicCredentials(providerId: string): Promise<PublicCredential[]> {
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_provider_credentials", { p_provider_id: providerId });
  return (data ?? []).map((c) => ({
    type: c.credential_type,
    title: c.title,
    qualificationLevel: c.qualification_level,
    institution: c.institution,
    issuingBody: c.issuing_body,
    completedYear: c.completed_year,
    specialties: c.specialties ?? [],
    experienceYears: c.experience_years,
  }));
}

// ---- Admin ----------------------------------------------------------------------------

export type CredentialQueueRow = {
  id: string;
  providerId: string;
  displayName: string;
  type: CredentialType;
  title: string;
  submittedAt: string;
  submissionCount: number;
};

export async function listCredentialsForAdmin(): Promise<CredentialQueueRow[]> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const { data } = await supabase
    .from("professional_credentials")
    .select("id, provider_id, credential_type, title, submitted_at, submission_count")
    .eq("status", "pending")
    .order("submitted_at", { ascending: true })
    .limit(200);
  const rows = data ?? [];
  const ids = [...new Set(rows.map((r) => r.provider_id))];
  const { data: profiles } = ids.length
    ? await supabase.from("profiles").select("id, display_name").in("id", ids)
    : { data: [] as { id: string; display_name: string }[] };
  const names = new Map((profiles ?? []).map((p) => [p.id, p.display_name]));
  return rows.map((r) => ({
    id: r.id,
    providerId: r.provider_id,
    displayName: names.get(r.provider_id) ?? "Unknown",
    type: r.credential_type,
    title: r.title,
    submittedAt: r.submitted_at,
    submissionCount: r.submission_count,
  }));
}

const SIGNED_URL_TTL_SECONDS = 60;

export type ReviewDocument = { label: string; url: string | null; isPdf: boolean };
export type CredentialEvent = { event: string; at: string; note: string | null; byAdmin: boolean };

export type CredentialForReview = MyCredential & {
  providerId: string;
  displayName: string;
  roles: string[];
  identityStatus: VerificationStatus;
  verificationMethod: string | null;
  reviewedAt: string | null;
  documents: ReviewDocument[];
  history: CredentialEvent[];
};

export async function getCredentialForReview(credentialId: string): Promise<CredentialForReview | null> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const { data: c } = await supabase
    .from("professional_credentials")
    .select(`${MINE}, provider_id, document_path, verification_method, reviewed_at`)
    .eq("id", credentialId)
    .maybeSingle();
  if (!c) return null;

  const [{ data: profile }, { data: roles }, { data: identity }, { data: events }] = await Promise.all([
    supabase.from("profiles").select("display_name").eq("id", c.provider_id).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", c.provider_id),
    supabase.from("identity_verifications").select("status").eq("user_id", c.provider_id).maybeSingle(),
    supabase
      .from("credential_events")
      .select("event, created_at, note, actor_id")
      .eq("credential_id", credentialId)
      .order("id", { ascending: true }),
  ]);

  // Signed with the admin's own session (storage RLS allows admins); 60 s links.
  const paths = [
    ...(c.document_path ? [{ label: "Certificate", path: c.document_path }] : []),
    ...c.supporting_document_paths.map((path, i) => ({ label: `Supporting document ${i + 1}`, path })),
  ];
  // Every admin view of private professional documents is audited; no audit row, no links.
  const { error: auditError } = paths.length
    ? await supabase.rpc("admin_log_document_access", {
        p_kind: "professional_documents",
        p_target_table: "professional_credentials",
        p_target_id: credentialId,
      })
    : { error: null };
  const documents = await Promise.all(
    paths.map(async ({ label, path }) => {
      if (auditError) return { label, url: null, isPdf: path.toLowerCase().endsWith(".pdf") };
      const { data: signed } = await supabase.storage.from("professional-documents").createSignedUrl(path, SIGNED_URL_TTL_SECONDS);
      return { label, url: signed?.signedUrl ?? null, isPdf: path.toLowerCase().endsWith(".pdf") };
    }),
  );

  return {
    id: c.id,
    type: c.credential_type,
    title: c.title,
    status: c.status as VerificationStatus,
    submittedAt: c.submitted_at,
    submissionCount: c.submission_count,
    institution: c.institution,
    qualificationLevel: c.qualification_level,
    issuingBody: c.issuing_body,
    registrationNumber: c.registration_number,
    issuedOn: c.issued_on,
    expiresOn: c.expires_on,
    specialties: c.specialties,
    experienceYears: c.experience_years,
    referenceName: c.reference_name,
    referencePhone: c.reference_phone,
    referenceRelationship: c.reference_relationship,
    supportingCount: c.supporting_document_paths.length,
    reviewNote: c.review_note,
    providerId: c.provider_id,
    displayName: profile?.display_name ?? "Unknown",
    roles: (roles ?? []).map((r) => r.role),
    identityStatus: (identity?.status ?? "not_submitted") as VerificationStatus,
    verificationMethod: c.verification_method,
    reviewedAt: c.reviewed_at,
    documents,
    history: (events ?? []).map((e) => ({
      event: e.event,
      at: e.created_at,
      note: e.note,
      byAdmin: e.actor_id !== null && e.actor_id !== c.provider_id,
    })),
  };
}
