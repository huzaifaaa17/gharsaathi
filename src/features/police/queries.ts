import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { requireRole, requireUser } from "@/lib/auth/session";
import type { PoliceRejectionReason, PoliceStatus } from "./status";

export type PoliceRecord = {
  providerId: string;
  status: PoliceStatus;
  requestedAt: string;
  requestedByAdmin: boolean;
  requestNote: string | null;
  authority: string | null;
  district: string | null;
  applicationReference: string | null;
  appliedOn: string | null;
  referenceNumber: string | null;
  verifiedOn: string | null;
  expiresOn: string | null;
  submittedAt: string | null;
  submissionCount: number;
  reviewedAt: string | null;
  rejectionReason: PoliceRejectionReason | null;
  reviewNote: string | null;
  documentPath: string | null;
};

const COLUMNS =
  "provider_id, status, requested_at, requested_by, request_note, authority, district, application_reference, applied_on, reference_number, verified_on, expires_on, submitted_at, submission_count, reviewed_at, rejection_reason, review_note, document_path";

type Row = {
  provider_id: string;
  status: PoliceStatus;
  requested_at: string;
  requested_by: string | null;
  request_note: string | null;
  authority: string | null;
  district: string | null;
  application_reference: string | null;
  applied_on: string | null;
  reference_number: string | null;
  verified_on: string | null;
  expires_on: string | null;
  submitted_at: string | null;
  submission_count: number;
  reviewed_at: string | null;
  rejection_reason: PoliceRejectionReason | null;
  review_note: string | null;
  document_path: string | null;
};

const toRecord = (r: Row): PoliceRecord => ({
  providerId: r.provider_id,
  status: r.status,
  requestedAt: r.requested_at,
  requestedByAdmin: r.requested_by !== null && r.requested_by !== r.provider_id,
  requestNote: r.request_note,
  authority: r.authority,
  district: r.district,
  applicationReference: r.application_reference,
  appliedOn: r.applied_on,
  referenceNumber: r.reference_number,
  verifiedOn: r.verified_on,
  expiresOn: r.expires_on,
  submittedAt: r.submitted_at,
  submissionCount: r.submission_count,
  reviewedAt: r.reviewed_at,
  rejectionReason: r.rejection_reason,
  reviewNote: r.review_note,
  documentPath: r.document_path,
});

/** The signed-in provider's own record (RLS: owner or admin only). */
export const getMyPoliceVerification = cache(async (): Promise<PoliceRecord | null> => {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase.from("police_verifications").select(COLUMNS).eq("provider_id", user.id).maybeSingle();
  return data ? toRecord(data as Row) : null;
});

// ---- Admin ----------------------------------------------------------------------------

export type PoliceQueueRow = PoliceRecord & { displayName: string };

async function displayNames(ids: string[]): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id, display_name").in("id", ids);
  return new Map((data ?? []).map((p) => [p.id, p.display_name]));
}

/** Everything that is not finished yet, submitted (needs a decision) first. */
export async function listPoliceForAdmin(): Promise<PoliceQueueRow[]> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const { data } = await supabase
    .from("police_verifications")
    .select(COLUMNS)
    .in("status", ["submitted", "pending", "requested"])
    .order("submitted_at", { ascending: true, nullsFirst: false })
    .order("requested_at", { ascending: true })
    .limit(200);
  const rows = ((data ?? []) as Row[]).map(toRecord);
  const names = await displayNames(rows.map((r) => r.providerId));
  const order: Record<string, number> = { submitted: 0, pending: 1, requested: 2 };
  return rows
    .map((r) => ({ ...r, displayName: names.get(r.providerId) ?? "Unknown" }))
    .sort((a, b) => order[a.status] - order[b.status]);
}

/** Providers with no police record yet, so an admin can ask them to start. */
export async function listProvidersWithoutPolice(): Promise<{ providerId: string; displayName: string; roles: string[] }[]> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const [{ data: roles }, { data: existing }] = await Promise.all([
    supabase.from("user_roles").select("user_id, role").in("role", ["house_helper", "nurse", "physiotherapist"]),
    supabase.from("police_verifications").select("provider_id"),
  ]);
  const started = new Set((existing ?? []).map((r) => r.provider_id));
  const byUser = new Map<string, string[]>();
  for (const r of roles ?? []) {
    if (started.has(r.user_id)) continue;
    byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r.role]);
  }
  const ids = [...byUser.keys()].slice(0, 100);
  const names = await displayNames(ids);
  return ids.map((id) => ({ providerId: id, displayName: names.get(id) ?? "Unknown", roles: byUser.get(id) ?? [] }));
}

const SIGNED_URL_TTL_SECONDS = 60;

export type PoliceForReview = {
  displayName: string;
  roles: string[];
  record: PoliceRecord | null;
  document: { url: string | null; isPdf: boolean } | null;
};

export async function getPoliceForReview(providerId: string): Promise<PoliceForReview | null> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const [{ data: profile }, { data: roles }, { data: row }] = await Promise.all([
    supabase.from("profiles").select("display_name").eq("id", providerId).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", providerId),
    supabase.from("police_verifications").select(COLUMNS).eq("provider_id", providerId).maybeSingle(),
  ]);
  if (!profile) return null;
  const record = row ? toRecord(row as Row) : null;

  let document: PoliceForReview["document"] = null;
  if (record?.documentPath) {
    // Signed with the admin's own session (storage RLS allows admins); expires in 60 s.
    // Every admin view of a police document is audited; no audit row, no link.
    const { error: auditError } = await supabase.rpc("admin_log_document_access", {
      p_kind: "police_documents",
      p_target_table: "police_verifications",
      p_target_id: providerId,
    });
    const { data: signed } = auditError
      ? { data: null }
      : await supabase.storage.from("police-documents").createSignedUrl(record.documentPath, SIGNED_URL_TTL_SECONDS);
    document = { url: signed?.signedUrl ?? null, isPdf: record.documentPath.toLowerCase().endsWith(".pdf") };
  }

  return { displayName: profile.display_name, roles: (roles ?? []).map((r) => r.role), record, document };
}
