import { z } from "zod";
import { Constants, type Enums } from "@/types/database";
import { APP_ROLES, type AppRole } from "@/lib/auth/roles";
import { isLocalDateTime, karachiLocalToIso } from "@/lib/time";

/**
 * Admin input rules. Pure module: used by the forms for instant feedback and
 * again by the Server Actions, and the database functions check everything a
 * third time (admin check, reason length, allowed states).
 */

export const ROLE_LABELS: Record<AppRole, string> = {
  customer: "Customer",
  house_helper: "House helper",
  nurse: "Nurse",
  physiotherapist: "Physiotherapist",
  admin: "Admin",
};

export const IDENTITY_STATUS_LABELS: Record<Enums<"verification_status">, string> = {
  not_submitted: "Not submitted",
  pending: "Waiting for review",
  verified: "Verified",
  rejected: "Rejected",
  resubmission_required: "Resubmission requested",
};

export const PAGE_SIZE = 25;

const uuid = z.string().uuid("Invalid id.");
/** Every sensitive admin action carries a reason, which goes into the audit log. */
export const reasonField = z
  .string()
  .trim()
  .min(5, "Give a reason (at least 5 characters). It is kept in the audit log.")
  .max(500, "Keep the reason under 500 characters.");

export const reasonSchema = z.object({ reason: reasonField });
export type ReasonInput = z.input<typeof reasonSchema>;

export const setRoleSchema = z.object({
  userId: uuid,
  role: z.enum(APP_ROLES),
  grant: z.boolean(),
  reason: reasonField,
});

// ---------------------------------------------------------------------------
// Suspension: a duration or a custom end (Pakistan time), or until reinstated.
// ---------------------------------------------------------------------------
export const SUSPENSION_DURATIONS = ["1d", "3d", "7d", "30d", "custom", "indefinite"] as const;
export type SuspensionDuration = (typeof SUSPENSION_DURATIONS)[number];
export const SUSPENSION_DURATION_LABELS: Record<SuspensionDuration, string> = {
  "1d": "1 day",
  "3d": "3 days",
  "7d": "7 days",
  "30d": "30 days",
  custom: "Until a date I choose",
  indefinite: "Until an admin reinstates",
};
const DURATION_DAYS: Partial<Record<SuspensionDuration, number>> = { "1d": 1, "3d": 3, "7d": 7, "30d": 30 };
/** Same limit as the database (admin_set_suspended). */
export const MAX_SUSPENSION_DAYS = 5 * 365;

/** The form: reason, duration and (for "custom") a Karachi date-time "YYYY-MM-DDTHH:mm". */
export const suspendFormSchema = z
  .object({
    reason: reasonField,
    duration: z.enum(SUSPENSION_DURATIONS, { message: "Choose how long." }),
    until: z.string().trim().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.duration !== "custom") return;
    const end = v.until && isLocalDateTime(v.until) ? safeKarachiIso(v.until) : null;
    if (!end) {
      ctx.addIssue({ code: "custom", path: ["until"], message: "Choose the date and time the suspension ends." });
      return;
    }
    const ms = Date.parse(end) - Date.now();
    if (ms <= 5 * 60_000) ctx.addIssue({ code: "custom", path: ["until"], message: "The end must be in the future." });
    else if (ms > MAX_SUSPENSION_DAYS * 86_400_000) ctx.addIssue({ code: "custom", path: ["until"], message: "Suspensions can last at most 5 years." });
  });
export type SuspendFormInput = z.input<typeof suspendFormSchema>;

function safeKarachiIso(local: string): string | null {
  try {
    return karachiLocalToIso(local);
  } catch {
    return null;
  }
}

/** The end instant (ISO) for a validated form, or null for "until reinstated". */
export function suspensionEnd(v: z.output<typeof suspendFormSchema>, now: number = Date.now()): string | null {
  if (v.duration === "indefinite") return null;
  if (v.duration === "custom") return safeKarachiIso(v.until ?? "");
  return new Date(now + (DURATION_DAYS[v.duration] ?? 1) * 86_400_000).toISOString();
}

export const suspendSchema = z.object({ userId: uuid, suspend: z.boolean(), reason: reasonField });

/** Admin account deletion: the account name typed to confirm, plus a reason for the audit log. */
export const adminDeleteSchema = z.object({
  confirmName: z.string().trim().min(1, "Type the account name to confirm.").max(100),
  reason: reasonField,
});
export type AdminDeleteInput = z.input<typeof adminDeleteSchema>;
export const listingBlockSchema = z.object({ providerId: uuid, block: z.boolean(), reason: reasonField });
export const serviceDisableSchema = z.object({ serviceId: uuid, disable: z.boolean(), reason: reasonField });
export const reviewHiddenSchema = z.object({ reviewId: uuid, hidden: z.boolean(), reason: reasonField });
export const cancelBookingSchema = z.object({ bookingId: uuid, reason: reasonField });
export const revokeIdentitySchema = z.object({ userId: uuid, reason: reasonField });
export const categoryActiveSchema = z.object({ categoryId: z.number().int().positive(), active: z.boolean() });

export const PAYMENT_STATUSES = Constants.public.Enums.payment_status;
export const paymentStatusSchema = z.object({
  bookingId: uuid,
  status: z.enum(PAYMENT_STATUSES, { message: "Choose a payment status." }),
  reason: reasonField,
});
export type PaymentStatusInput = z.input<typeof paymentStatusSchema>;

export const REPORT_STATUSES = Constants.public.Enums.report_status;
export const reportUpdateSchema = z
  .object({
    reportId: uuid,
    status: z.enum(REPORT_STATUSES, { message: "Choose a status." }),
    note: z.string().trim().max(1000, "Keep the note under 1000 characters.").optional().default(""),
  })
  .refine((v) => !(v.status === "resolved" || v.status === "dismissed") || v.note.length >= 5, {
    path: ["note"],
    message: "Explain the outcome (at least 5 characters) before closing a report.",
  });
export type ReportUpdateInput = z.input<typeof reportUpdateSchema>;

// ---------------------------------------------------------------------------
// List filters (from the URL). Unknown values fall back to "no filter" rather
// than erroring, because people edit URLs by hand.
// ---------------------------------------------------------------------------
type Raw = Record<string, string | string[] | undefined>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;
const pick = <T extends string>(allowed: readonly T[], v: string | undefined): T | undefined =>
  v && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;

export function parsePage(raw: Raw): number {
  const n = Number.parseInt(first(raw.page) ?? "1", 10);
  return Number.isFinite(n) && n >= 1 && n <= 10_000 ? n : 1;
}

export const USER_STATUSES = ["active", "suspended", "deleted"] as const;
export function parseUserFilters(raw: Raw) {
  return {
    q: first(raw.q)?.slice(0, 100),
    role: pick(APP_ROLES, first(raw.role)),
    status: pick(USER_STATUSES, first(raw.status)),
    page: parsePage(raw),
  };
}
export type UserFilters = ReturnType<typeof parseUserFilters>;

export const SERVICE_STATES = ["active", "inactive", "disabled"] as const;
export function parseServiceFilters(raw: Raw) {
  return { q: first(raw.q)?.slice(0, 100), state: pick(SERVICE_STATES, first(raw.state)), page: parsePage(raw) };
}
export type ServiceFilters = ReturnType<typeof parseServiceFilters>;

export const LISTING_STATES = ["listed", "unlisted", "blocked"] as const;
export function parseListingFilters(raw: Raw) {
  return { q: first(raw.q)?.slice(0, 100), state: pick(LISTING_STATES, first(raw.state)), page: parsePage(raw) };
}
export type ListingFilters = ReturnType<typeof parseListingFilters>;

export function parseReportFilters(raw: Raw) {
  return { status: pick(REPORT_STATUSES, first(raw.status)), page: parsePage(raw) };
}
export type ReportFilters = ReturnType<typeof parseReportFilters>;

export const BOOKING_STATUSES = Constants.public.Enums.booking_status;
export const ENGAGEMENT_FILTERS = ["one_time", "employment"] as const;
export function parseBookingFilters(raw: Raw) {
  return {
    status: pick(BOOKING_STATUSES, first(raw.status)),
    payment: pick(PAYMENT_STATUSES, first(raw.payment)),
    kind: pick(ENGAGEMENT_FILTERS, first(raw.kind)),
    user: z.uuid().safeParse(first(raw.user)).data,
    page: parsePage(raw),
  };
}
export type BookingFilters = ReturnType<typeof parseBookingFilters>;

/** Audit actions are dotted names (user.suspend); filter on the area before the dot. */
export const AUDIT_AREAS = {
  identity: "Identity",
  credential: "Credentials",
  police: "Police",
  role: "Roles",
  user: "Suspensions",
  listing: "Listings",
  service: "Services",
  booking: "Bookings",
  report: "Reports",
  review: "Reviews",
  document: "Document views",
  category: "Categories",
} as const;
export type AuditArea = keyof typeof AUDIT_AREAS;
export function parseAuditFilters(raw: Raw) {
  const target = first(raw.target);
  return {
    area: pick(Object.keys(AUDIT_AREAS) as AuditArea[], first(raw.area)),
    // Target ids are uuids or numbers; anything else is ignored.
    target: target && /^[0-9a-f-]{1,64}$/i.test(target) ? target : undefined,
    page: parsePage(raw),
  };
}
export type AuditFilters = ReturnType<typeof parseAuditFilters>;

/** Builds `?a=1&b=2` from the non-empty values (for filter and pagination links). */
export function toQuery(values: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(values)) if (v !== undefined && v !== "" && !(k === "page" && v === 1)) params.set(k, String(v));
  const s = params.toString();
  return s ? `?${s}` : "";
}
