export const VERIFICATION_STATUSES = ["not_submitted", "pending", "verified", "rejected", "resubmission_required"] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUSES)[number];

/** Whether the user may (re)submit documents in this state. */
export const canSubmit = (status: VerificationStatus) =>
  status === "not_submitted" || status === "rejected" || status === "resubmission_required";
