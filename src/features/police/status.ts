import { Constants, type Enums } from "@/types/database";

/**
 * Police verification is a separate track from CNIC identity verification.
 * The database (police_verifications + its RPCs) is the authority; these pure
 * helpers mirror its rules for display and to decide which forms to show.
 *
 * Nothing here is derived from a CNIC, and nothing here says anything about a
 * person's criminal history: a status only describes the verification process.
 */
export type PoliceStatus = Enums<"police_verification_status">;
export type PoliceRejectionReason = Enums<"police_rejection_reason">;

export const POLICE_REJECTION_REASONS = Constants.public.Enums.police_rejection_reason;

/** What the provider (and admin) sees; "expired" is a completed record past its expiry date. */
export type PoliceView = "none" | PoliceStatus | "expired";

export type PoliceRecordSummary = { status: PoliceStatus; expiresOn: string | null };

export function policeView(record: PoliceRecordSummary | null, today: string): PoliceView {
  if (!record) return "none";
  if (record.status === "completed" && record.expiresOn !== null && record.expiresOn < today) return "expired";
  return record.status;
}

/** The ONLY meaning of "police verified": completed by an admin and not expired. */
export function isPoliceVerified(record: PoliceRecordSummary | null, today: string): boolean {
  return policeView(record, today) === "completed";
}

/** Which provider actions the database will accept from this state. */
export function policeActions(view: PoliceView): { canStart: boolean; canFileApplication: boolean; canSubmitEvidence: boolean } {
  switch (view) {
    case "none":
    case "rejected":
    case "expired":
      return { canStart: true, canFileApplication: true, canSubmitEvidence: true };
    case "requested":
    case "pending":
      return { canStart: false, canFileApplication: true, canSubmitEvidence: true };
    case "submitted":
    case "completed":
      return { canStart: false, canFileApplication: false, canSubmitEvidence: false };
  }
}

export const POLICE_VIEW_LABELS: Record<PoliceView, string> = {
  none: "Not started",
  requested: "Requested",
  pending: "Applied – waiting for the police",
  submitted: "Submitted – in review",
  completed: "Police verified",
  rejected: "Not accepted",
  expired: "Expired",
};

export const POLICE_VIEW_DESCRIPTIONS: Record<PoliceView, string> = {
  none: "You have not started police verification.",
  requested: "Police verification has been requested. Apply for a police character certificate, then tell us here.",
  pending: "You have applied to the police. Upload the certificate here once you receive it.",
  submitted: "Your certificate is with GharSaathi. We confirm it with the issuing authority before marking you verified.",
  completed: "Your police certificate was confirmed with the issuing authority.",
  rejected: "We could not accept the evidence you sent. See the reason below, then submit again.",
  expired: "Your police verification has expired. Please submit a new certificate.",
};

/** Reasons describe the document, never the person. */
export const REJECTION_REASON_LABELS: Record<PoliceRejectionReason, string> = {
  document_unreadable: "The document could not be read clearly",
  details_mismatch: "The details do not match your account",
  not_authentic: "The issuing authority could not confirm the certificate",
  expired: "The certificate has expired",
  authority_not_recognised: "The issuing office is not an authorised police authority",
  other: "Other (see note)",
};

/** Customers only ever see this: a yes/no badge, never documents, numbers or reasons. */
export function publicPoliceLabel(verified: boolean): string {
  return verified ? "Police verified" : "Not police verified";
}
