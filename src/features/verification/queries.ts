import "server-only";
import { createClient } from "@/lib/supabase/server";
import { requireRole, requireUser } from "@/lib/auth/session";
import type { Enums } from "@/types/database";
import type { VerificationStatus } from "./status";
import { throwSupabaseError } from "@/lib/supabase/errors";

export type MyVerification = {
  status: VerificationStatus;
  reviewNote: string | null;
  rejectionReason: Enums<"identity_rejection_reason"> | null;
  submittedAt: string | null;
  cnicMasked: string | null;
};

/** The signed-in user's own verification state (RLS: owner only). */
export async function getMyVerification(): Promise<MyVerification> {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from("identity_verifications")
    .select("status, review_note, rejection_reason, submitted_at, cnic_masked")
    .eq("user_id", user.id)
    .maybeSingle();

  if (!data) return { status: "not_submitted", reviewNote: null, rejectionReason: null, submittedAt: null, cnicMasked: null };
  return {
    status: data.status as VerificationStatus,
    reviewNote: data.review_note,
    rejectionReason: data.rejection_reason,
    submittedAt: data.submitted_at,
    cnicMasked: data.cnic_masked,
  };
}

export type PendingVerificationRow = {
  userId: string;
  fullLegalName: string;
  cnicMasked: string;
  submittedAt: string;
  submissionCount: number;
  roles: string[];
};

export async function listVerificationsForAdmin(status: VerificationStatus = "pending"): Promise<PendingVerificationRow[]> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("identity_verifications")
    .select("user_id, full_legal_name, cnic_masked, submitted_at, submission_count")
    .eq("status", status)
    .order("submitted_at", { ascending: true })
    .limit(100);
  if (error) throwSupabaseError(error);

  const ids = (data ?? []).map((r) => r.user_id);
  const { data: roles } = ids.length
    ? await supabase.from("user_roles").select("user_id, role").in("user_id", ids)
    : { data: [] as { user_id: string; role: string }[] };

  return (data ?? []).map((r) => ({
    userId: r.user_id,
    fullLegalName: r.full_legal_name,
    cnicMasked: r.cnic_masked,
    submittedAt: r.submitted_at,
    submissionCount: r.submission_count,
    roles: (roles ?? []).filter((x) => x.user_id === r.user_id).map((x) => x.role),
  }));
}

export type VerificationForReview = {
  userId: string;
  fullLegalName: string;
  /** Full CNIC while the submission is pending review (each reveal is audited), otherwise masked. */
  cnicDisplay: string;
  cnicIsFull: boolean;
  status: VerificationStatus;
  submittedAt: string;
  submissionCount: number;
  reviewNote: string | null;
  rejectionReason: Enums<"identity_rejection_reason"> | null;
  consentVersion: string;
  consentGivenAt: string;
  phone: string | null;
  address: { line: string; landmark: string | null; area: string; city: string } | null;
  documents: { kind: "cnicFront" | "cnicBack" | "photo"; url: string | null; isPdf: boolean }[];
};

/** Signed URLs are short-lived (60 s) and created with the admin's own session (RLS allows admins). */
const SIGNED_URL_TTL_SECONDS = 60;

export async function getVerificationForReview(userId: string): Promise<VerificationForReview | null> {
  await requireRole(["admin"]);
  const supabase = await createClient();

  const { data: v } = await supabase
    .from("identity_verifications")
    .select(
      "user_id, full_legal_name, cnic_masked, status, submitted_at, submission_count, review_note, rejection_reason, consent_version, consent_given_at, cnic_front_path, cnic_back_path, photo_path, addresses(address_line, landmark, area_name, cities(name))",
    )
    .eq("user_id", userId)
    .maybeSingle();
  if (!v) return null;

  const { data: priv } = await supabase.from("user_private").select("phone").eq("user_id", userId).maybeSingle();

  // The full CNIC lives encrypted outside the API schema. Reveal it only when
  // the admin is actually deciding on a pending submission; the RPC audits it.
  let cnicFull: string | null = null;
  if (v.status === "pending") {
    const { data: revealed } = await supabase.rpc("admin_reveal_cnic", { p_user_id: userId });
    cnicFull = typeof revealed === "string" ? revealed : null;
  }

  const paths = [
    ["cnicFront", v.cnic_front_path],
    ["cnicBack", v.cnic_back_path],
    ["photo", v.photo_path],
  ] as const;
  // Every admin view of private identity documents is audited; no audit row, no links.
  const { error: auditError } = await supabase.rpc("admin_log_document_access", {
    p_kind: "identity_documents",
    p_target_table: "identity_verifications",
    p_target_id: userId,
  });
  const { data: signed } = auditError
    ? { data: null }
    : await supabase.storage.from("identity-documents").createSignedUrls(paths.map(([, p]) => p), SIGNED_URL_TTL_SECONDS);

  type AddressJoin = { address_line: string; landmark: string | null; area_name: string; cities: { name: string } | null } | null;
  const addr = v.addresses as unknown as AddressJoin;

  return {
    userId: v.user_id,
    fullLegalName: v.full_legal_name,
    cnicDisplay: cnicFull ?? v.cnic_masked,
    cnicIsFull: cnicFull !== null,
    status: v.status as VerificationStatus,
    submittedAt: v.submitted_at,
    submissionCount: v.submission_count,
    reviewNote: v.review_note,
    rejectionReason: v.rejection_reason,
    consentVersion: v.consent_version,
    consentGivenAt: v.consent_given_at,
    phone: priv?.phone ?? null,
    address: addr
      ? { line: addr.address_line, landmark: addr.landmark, area: addr.area_name, city: addr.cities?.name ?? "" }
      : null,
    documents: paths.map(([kind, p], i) => ({
      kind,
      url: signed?.[i]?.signedUrl ?? null,
      isPdf: p.toLowerCase().endsWith(".pdf"),
    })),
  };
}
