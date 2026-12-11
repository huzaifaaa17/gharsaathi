import type { Json } from "@/types/database";

/**
 * A short, safe summary of what changed. Only scalar fields are shown, and
 * anything that could be sensitive (paths, CNIC values, notes) is left out:
 * the audit log is for "who did what, when, why", not a copy of the data.
 */
const HIDDEN_KEYS = /path|cnic|note|address|phone|email|details|body/i;
export function summariseChange(before: Json | null, after: Json | null): string | null {
  const flat = (v: Json | null) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.entries(v).filter(([k, x]) => !HIDDEN_KEYS.test(k) && (x === null || ["string", "number", "boolean"].includes(typeof x)))
      : [];
  const b = new Map(flat(before));
  const parts: string[] = [];
  for (const [k, v] of flat(after)) {
    if (k === "updated_at" || k === "created_at") continue;
    const old = b.get(k);
    if (b.has(k) && old === v) continue;
    parts.push(b.has(k) ? `${k}: ${String(old)} → ${String(v)}` : `${k}: ${String(v)}`);
  }
  return parts.length ? parts.slice(0, 4).join("; ") : null;
}

/** Where an audit entry's target can be opened in the admin area (if anywhere). */
export function auditTargetHref(row: { targetTable: string; targetId: string }): string | null {
  switch (row.targetTable) {
    case "profiles":
    case "user_roles":
    case "provider_profiles":
      return `/admin/users/${row.targetId}`;
    case "identity_verifications":
      return `/admin/users/${row.targetId}`;
    case "professional_credentials":
      return `/admin/verifications/credentials/${row.targetId}`;
    case "police_verifications":
      return `/admin/verifications/police/${row.targetId}`;
    case "bookings":
      return `/admin/bookings/${row.targetId}`;
    case "reports":
      return `/admin/reports/${row.targetId}`;
    default:
      return null;
  }
}
