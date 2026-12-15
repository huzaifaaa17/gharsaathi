/**
 * Account status shown to other people. Mirrors the database rule
 * (private.is_suspended): a suspension counts only while it is running, so a
 * timed suspension ends by itself without any clean-up.
 */
export type AccountStatus = "active" | "suspended" | "deleted";

export type AccountStatusFields = {
  deleted_at?: string | null;
  suspended_at?: string | null;
  suspended_until?: string | null;
};

/** Profile columns to select for accountStatus(). */
export const ACCOUNT_STATUS_COLUMNS = "deleted_at, suspended_at, suspended_until";

export function accountStatus(p: AccountStatusFields | null | undefined, now: number = Date.now()): AccountStatus {
  if (!p) return "active";
  if (p.deleted_at) return "deleted";
  if (p.suspended_at && (!p.suspended_until || Date.parse(p.suspended_until) > now)) return "suspended";
  return "active";
}

export const ACCOUNT_STATUS_LABELS: Record<Exclude<AccountStatus, "active">, string> = {
  suspended: "Suspended account",
  deleted: "Deleted account",
};
