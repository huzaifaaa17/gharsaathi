import "server-only";

import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/session";
import type { AppRole } from "@/lib/auth/roles";
import type { Enums, Json } from "@/types/database";
import { summariseChange } from "./audit";
import type { ReviewFilter } from "@/features/reviews/schemas";
import {
  PAGE_SIZE,
  type AuditFilters,
  type BookingFilters,
  type ListingFilters,
  type ReportFilters,
  type ServiceFilters,
  type UserFilters,
} from "./schemas";

/**
 * Admin read models. Every function starts with requireRole(["admin"]) and
 * reads through the admin's own session, so the database's admin RLS policies
 * and admin-only RPCs apply as well (defence in depth: a missed check here
 * still returns nothing to a non-admin).
 *
 * Nothing here returns full CNIC numbers, document paths or exact home
 * addresses. Those stay on the verification review pages, which audit access.
 */

const range = (page: number) => [(page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1] as const;
const nameMap = (rows: { id: string; display_name: string }[] | null) => new Map((rows ?? []).map((r) => [r.id, r.display_name]));

async function displayNames(ids: (string | null | undefined)[]) {
  const unique = [...new Set(ids.filter((id): id is string => !!id))];
  if (!unique.length) return new Map<string, string>();
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id, display_name").in("id", unique);
  return nameMap(data);
}

export type Paged<T> = { rows: T[]; total: number; page: number; pageCount: number };
const paged = <T>(rows: T[], total: number, page: number): Paged<T> => ({
  rows,
  total,
  page,
  pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)),
});

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------
export type AdminStats = {
  users: number;
  suspendedUsers: number;
  byRole: Record<AppRole, number>;
  bookingsTotal: number;
  bookingsByStatus: Partial<Record<Enums<"booking_status">, number>>;
  activeEmployment: number;
  pendingIdentity: number;
  pendingCredentials: number;
  pendingPolice: number;
  pendingTotal: number;
  listedProviders: number;
  blockedListings: number;
  activeServices: number;
  disputedPayments: number;
  openReports: number;
};

const num = (v: Json | undefined) => (typeof v === "number" ? v : Number(v ?? 0) || 0);
const obj = (v: Json | undefined) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, Json>) : {});

export async function getAdminStats(): Promise<AdminStats> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_platform_stats");
  if (error) throw new Error("Could not load platform statistics.");
  const s = obj(data);
  const roles = obj(s.users_by_role);
  const bookings = obj(s.bookings_by_status);
  const pendingIdentity = num(s.pending_identity);
  const pendingCredentials = num(s.pending_credentials);
  const pendingPolice = num(s.pending_police);
  return {
    users: num(s.users),
    suspendedUsers: num(s.suspended_users),
    byRole: {
      customer: num(roles.customer),
      house_helper: num(roles.house_helper),
      nurse: num(roles.nurse),
      physiotherapist: num(roles.physiotherapist),
      admin: num(roles.admin),
    },
    bookingsTotal: num(s.bookings_total),
    bookingsByStatus: Object.fromEntries(Object.entries(bookings).map(([k, v]) => [k, num(v)])),
    activeEmployment: num(s.active_employment),
    pendingIdentity,
    pendingCredentials,
    pendingPolice,
    pendingTotal: pendingIdentity + pendingCredentials + pendingPolice,
    listedProviders: num(s.listed_providers),
    blockedListings: num(s.blocked_listings),
    activeServices: num(s.active_services),
    disputedPayments: num(s.disputed_payments),
    openReports: num(s.open_reports),
  };
}

// ---------------------------------------------------------------------------
// Users
// ---------------------------------------------------------------------------
export type AdminUserRow = {
  id: string;
  displayName: string;
  email: string | null;
  phone: string | null;
  roles: AppRole[];
  identityStatus: Enums<"verification_status">;
  /** Only while the suspension is running (null once it has ended). */
  suspendedAt: string | null;
  /** End of a running timed suspension; null = until reinstated (or not suspended). */
  suspendedUntil: string | null;
  isSuspended: boolean;
  suspensionReason: string | null;
  deletedAt: string | null;
  createdAt: string;
  lastSignInAt: string | null;
};

type UserRpcRow = {
  id: string;
  display_name: string;
  email: string | null;
  phone: string | null;
  roles: AppRole[];
  identity_status: Enums<"verification_status">;
  suspended_at: string | null;
  suspended_until: string | null;
  is_suspended: boolean;
  suspension_reason: string | null;
  deleted_at: string | null;
  created_at: string;
  last_sign_in_at: string | null;
  total_count: number;
};

const toUser = (r: UserRpcRow): AdminUserRow => ({
  id: r.id,
  displayName: r.display_name,
  email: r.email,
  phone: r.phone,
  roles: r.roles ?? [],
  identityStatus: r.identity_status,
  suspendedAt: r.suspended_at,
  suspendedUntil: r.suspended_until,
  isSuspended: Boolean(r.is_suspended),
  suspensionReason: r.suspension_reason,
  deletedAt: r.deleted_at,
  createdAt: r.created_at,
  lastSignInAt: r.last_sign_in_at,
});

export async function listUsers(f: UserFilters): Promise<Paged<AdminUserRow>> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_list_users", {
    p_search: f.q,
    p_role: f.role,
    p_status: f.status,
    p_limit: PAGE_SIZE,
    p_offset: (f.page - 1) * PAGE_SIZE,
  });
  if (error) throw new Error("Could not load users.");
  const rows = (data ?? []) as unknown as UserRpcRow[];
  return paged(rows.map(toUser), Number(rows[0]?.total_count ?? 0), f.page);
}

export type AdminUserDetail = AdminUserRow & {
  identityRejectionReason: Enums<"identity_rejection_reason"> | null;
  listing: { isListed: boolean; blockedAt: string | null; blockReason: string | null; headline: string } | null;
  services: AdminServiceRow[];
  bookingCount: number;
  reportsAgainst: number;
  reportsFiled: number;
  blockedBy: number;
  audit: AuditRow[];
};

export async function getUserDetail(userId: string): Promise<AdminUserDetail | null> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("admin_list_users", { p_user_id: userId, p_limit: 1 });
  if (error) throw new Error("Could not load this user.");
  const row = ((data ?? []) as unknown as UserRpcRow[])[0];
  if (!row) return null;

  const [identity, listing, services, asCustomer, asProvider, against, filed, audit, blockedBy] = await Promise.all([
    supabase.from("identity_verifications").select("rejection_reason").eq("user_id", userId).maybeSingle(),
    supabase.from("provider_profiles").select("is_listed, listing_blocked_at, listing_block_reason, headline").eq("user_id", userId).maybeSingle(),
    supabase
      .from("provider_services")
      .select(SERVICE_SELECT)
      .eq("provider_id", userId)
      .order("created_at", { ascending: false }),
    supabase.from("bookings").select("id", { count: "exact", head: true }).eq("customer_id", userId),
    supabase.from("bookings").select("id", { count: "exact", head: true }).eq("provider_id", userId),
    supabase.from("reports").select("id", { count: "exact", head: true }).eq("reported_user_id", userId),
    supabase.from("reports").select("id", { count: "exact", head: true }).eq("reporter_id", userId),
    // Actions on this person, whichever table they touched.
    supabase.from("admin_audit_logs").select(AUDIT_SELECT).eq("target_id", userId).order("id", { ascending: false }).limit(20),
    // Safety signal: how many people blocked this person (admins only, RLS).
    supabase.from("user_blocks").select("blocker_id", { count: "exact", head: true }).eq("blocked_id", userId),
  ]);

  const names = await displayNames([userId, ...(audit.data ?? []).map((a) => a.admin_id)]);
  return {
    ...toUser(row),
    identityRejectionReason: identity.data?.rejection_reason ?? null,
    listing: listing.data
      ? {
          isListed: listing.data.is_listed,
          blockedAt: listing.data.listing_blocked_at,
          blockReason: listing.data.listing_block_reason,
          headline: listing.data.headline,
        }
      : null,
    services: (services.data ?? []).map((s) => toService(s as ServiceJoin, names)),
    bookingCount: (asCustomer.count ?? 0) + (asProvider.count ?? 0),
    reportsAgainst: against.count ?? 0,
    reportsFiled: filed.count ?? 0,
    blockedBy: blockedBy.count ?? 0,
    audit: (audit.data ?? []).map((a) => toAudit(a, names)),
  };
}

// ---------------------------------------------------------------------------
// Services
// ---------------------------------------------------------------------------
const SERVICE_SELECT =
  "id, provider_id, title, price_pkr, pricing_unit, engagement_type, is_active, admin_disabled_at, admin_disabled_reason, created_at, service_categories(name)";
type ServiceJoin = {
  id: string;
  provider_id: string;
  title: string;
  price_pkr: number;
  pricing_unit: Enums<"pricing_unit">;
  engagement_type: Enums<"engagement_type">;
  is_active: boolean;
  admin_disabled_at: string | null;
  admin_disabled_reason: string | null;
  created_at: string;
  service_categories: { name: string } | null;
};
export type AdminServiceRow = {
  id: string;
  providerId: string;
  providerName: string;
  title: string;
  category: string;
  pricePkr: number;
  pricingUnit: Enums<"pricing_unit">;
  engagementType: Enums<"engagement_type">;
  isActive: boolean;
  disabledAt: string | null;
  disabledReason: string | null;
  createdAt: string;
};
const toService = (s: ServiceJoin, names: Map<string, string>): AdminServiceRow => ({
  id: s.id,
  providerId: s.provider_id,
  providerName: names.get(s.provider_id) ?? "Unknown user",
  title: s.title,
  category: s.service_categories?.name ?? "—",
  pricePkr: s.price_pkr,
  pricingUnit: s.pricing_unit,
  engagementType: s.engagement_type,
  isActive: s.is_active,
  disabledAt: s.admin_disabled_at,
  disabledReason: s.admin_disabled_reason,
  createdAt: s.created_at,
});

/** Escapes % and _ so a search box cannot turn into a wildcard pattern. */
const like = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
/** PostgREST `or=` filters split on commas and parentheses; drop them from free text. */
const orSafe = (q: string) => q.replace(/[,()]/g, " ").trim();

export async function listServices(f: ServiceFilters): Promise<Paged<AdminServiceRow>> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  let query = supabase.from("provider_services").select(SERVICE_SELECT, { count: "exact" });
  if (f.state === "active") query = query.eq("is_active", true);
  if (f.state === "inactive") query = query.eq("is_active", false).is("admin_disabled_at", null);
  if (f.state === "disabled") query = query.not("admin_disabled_at", "is", null);
  if (f.q && orSafe(f.q)) query = query.ilike("title", like(orSafe(f.q)));
  const [from, to] = range(f.page);
  const { data, count, error } = await query.order("created_at", { ascending: false }).range(from, to);
  if (error) throw new Error("Could not load services.");
  const rows = (data ?? []) as unknown as ServiceJoin[];
  const names = await displayNames(rows.map((r) => r.provider_id));
  return paged(rows.map((r) => toService(r, names)), count ?? 0, f.page);
}

export type AdminCategoryRow = { id: number; name: string; slug: string; isActive: boolean; isHealthcare: boolean; serviceCount: number };

export async function listCategories(): Promise<AdminCategoryRow[]> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("service_categories")
    .select("id, name, slug, is_active, is_healthcare, provider_services(count)")
    .order("sort_order");
  if (error) throw new Error("Could not load categories.");
  return (data ?? []).map((c) => ({
    id: c.id,
    name: c.name,
    slug: c.slug,
    isActive: c.is_active,
    isHealthcare: c.is_healthcare,
    serviceCount: (c.provider_services as unknown as { count: number }[])?.[0]?.count ?? 0,
  }));
}

// ---------------------------------------------------------------------------
// Listings (provider profiles in the marketplace)
// ---------------------------------------------------------------------------
export type AdminListingRow = {
  providerId: string;
  displayName: string;
  headline: string;
  isListed: boolean;
  listedAt: string | null;
  blockedAt: string | null;
  blockReason: string | null;
  ratingAvg: number;
  ratingCount: number;
};

export async function listListings(f: ListingFilters): Promise<Paged<AdminListingRow>> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  let query = supabase
    .from("provider_profiles")
    .select("user_id, headline, is_listed, listed_at, listing_blocked_at, listing_block_reason, rating_avg, rating_count", { count: "exact" });
  if (f.state === "listed") query = query.eq("is_listed", true);
  if (f.state === "unlisted") query = query.eq("is_listed", false).is("listing_blocked_at", null);
  if (f.state === "blocked") query = query.not("listing_blocked_at", "is", null);
  if (f.q && orSafe(f.q)) {
    // provider_profiles has no foreign key to profiles; match names first.
    const { data: matches } = await supabase.from("profiles").select("id").ilike("display_name", like(orSafe(f.q))).limit(200);
    const ids = (matches ?? []).map((m) => m.id);
    if (!ids.length) return paged([], 0, f.page);
    query = query.in("user_id", ids);
  }
  const [from, to] = range(f.page);
  const { data, count, error } = await query.order("updated_at", { ascending: false }).range(from, to);
  if (error) throw new Error("Could not load listings.");
  const names = await displayNames((data ?? []).map((p) => p.user_id));
  return paged(
    (data ?? []).map((p) => ({
      providerId: p.user_id,
      displayName: names.get(p.user_id) ?? "Unknown user",
      headline: p.headline,
      isListed: p.is_listed,
      listedAt: p.listed_at,
      blockedAt: p.listing_blocked_at,
      blockReason: p.listing_block_reason,
      ratingAvg: Number(p.rating_avg),
      ratingCount: p.rating_count,
    })),
    count ?? 0,
    f.page,
  );
}

// ---------------------------------------------------------------------------
// Reports / complaints
// ---------------------------------------------------------------------------
export type AdminReportRow = {
  id: string;
  reason: Enums<"report_reason">;
  status: Enums<"report_status">;
  details: string;
  reporterId: string;
  reporterName: string;
  reportedUserId: string | null;
  reportedName: string | null;
  bookingId: string | null;
  messageId: number | null;
  reviewId: string | null;
  createdAt: string;
  handledAt: string | null;
  handledByName: string | null;
  adminNote: string | null;
};

const REPORT_SELECT = "id, reason, status, details, reporter_id, reported_user_id, booking_id, message_id, review_id, created_at, handled_at, handled_by, admin_note";
type ReportRaw = {
  id: string;
  reason: Enums<"report_reason">;
  status: Enums<"report_status">;
  details: string;
  reporter_id: string;
  reported_user_id: string | null;
  booking_id: string | null;
  message_id: number | null;
  review_id: string | null;
  created_at: string;
  handled_at: string | null;
  handled_by: string | null;
  admin_note: string | null;
};
const toReport = (r: ReportRaw, names: Map<string, string>): AdminReportRow => ({
  id: r.id,
  reason: r.reason,
  status: r.status,
  details: r.details,
  reporterId: r.reporter_id,
  reporterName: names.get(r.reporter_id) ?? "Unknown user",
  reportedUserId: r.reported_user_id,
  reportedName: r.reported_user_id ? (names.get(r.reported_user_id) ?? "Unknown user") : null,
  bookingId: r.booking_id,
  messageId: r.message_id,
  reviewId: r.review_id,
  createdAt: r.created_at,
  handledAt: r.handled_at,
  handledByName: r.handled_by ? (names.get(r.handled_by) ?? null) : null,
  adminNote: r.admin_note,
});

export async function listReports(f: ReportFilters): Promise<Paged<AdminReportRow>> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  let query = supabase.from("reports").select(REPORT_SELECT, { count: "exact" });
  query = f.status ? query.eq("status", f.status) : query.in("status", ["open", "in_review"]);
  const [from, to] = range(f.page);
  // Unhandled first, oldest first: nothing waits forever.
  const { data, count, error } = await query.order("created_at", { ascending: true }).range(from, to);
  if (error) throw new Error("Could not load reports.");
  const rows = (data ?? []) as ReportRaw[];
  const names = await displayNames(rows.flatMap((r) => [r.reporter_id, r.reported_user_id, r.handled_by]));
  return paged(rows.map((r) => toReport(r, names)), count ?? 0, f.page);
}

export type AdminReportDetail = AdminReportRow & {
  message: { body: string | null; senderName: string; createdAt: string; attachmentCount: number } | null;
  booking: AdminBookingRow | null;
  review: AdminReviewRow | null;
  audit: AuditRow[];
};

export async function getReport(reportId: string): Promise<AdminReportDetail | null> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const { data: r } = await supabase.from("reports").select(REPORT_SELECT).eq("id", reportId).maybeSingle();
  if (!r) return null;
  const report = r as ReportRaw;

  // Admins can read a message only because it was reported (RLS); the rest of
  // the conversation stays private.
  const [message, booking, audit, review] = await Promise.all([
    report.message_id
      ? supabase.from("messages").select("body, sender_id, created_at, attachment_count").eq("id", report.message_id).maybeSingle()
      : Promise.resolve({ data: null }),
    report.booking_id ? supabase.from("bookings").select(BOOKING_SELECT).eq("id", report.booking_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("admin_audit_logs").select(AUDIT_SELECT).eq("target_table", "reports").eq("target_id", reportId).order("id", { ascending: false }),
    report.review_id ? supabase.from("reviews").select(REVIEW_SELECT).eq("id", report.review_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const b = booking.data as BookingRaw | null;
  const rv = review.data as ReviewRaw | null;
  const names = await displayNames([
    rv?.customer_id,
    rv?.provider_id,
    report.reporter_id,
    report.reported_user_id,
    report.handled_by,
    message.data?.sender_id,
    b?.customer_id,
    b?.provider_id,
    ...(audit.data ?? []).map((a) => a.admin_id),
  ]);
  return {
    ...toReport(report, names),
    message: message.data
      ? {
          body: message.data.body,
          senderName: names.get(message.data.sender_id) ?? "Unknown user",
          createdAt: message.data.created_at,
          attachmentCount: message.data.attachment_count,
        }
      : null,
    booking: b ? toBooking(b, names) : null,
    review: rv ? toReview(rv, names, 0) : null,
    audit: (audit.data ?? []).map((a) => toAudit(a, names)),
  };
}

// ---------------------------------------------------------------------------
// Reviews (moderation)
// ---------------------------------------------------------------------------
const REVIEW_SELECT = "id, booking_id, customer_id, provider_id, rating, comment, is_hidden, hidden_reason, provider_reply, created_at";
type ReviewRaw = {
  id: string;
  booking_id: string;
  customer_id: string;
  provider_id: string;
  rating: number;
  comment: string | null;
  is_hidden: boolean;
  hidden_reason: string | null;
  provider_reply: string | null;
  created_at: string;
};
export type AdminReviewRow = {
  id: string;
  bookingId: string;
  customerId: string;
  customerName: string;
  providerId: string;
  providerName: string;
  rating: number;
  comment: string | null;
  hidden: boolean;
  hiddenReason: string | null;
  reply: string | null;
  createdAt: string;
  openReports: number;
};
const toReview = (r: ReviewRaw, names: Map<string, string>, openReports: number): AdminReviewRow => ({
  id: r.id,
  bookingId: r.booking_id,
  customerId: r.customer_id,
  customerName: names.get(r.customer_id) ?? "Unknown user",
  providerId: r.provider_id,
  providerName: names.get(r.provider_id) ?? "Unknown user",
  rating: r.rating,
  comment: r.comment,
  hidden: r.is_hidden,
  hiddenReason: r.hidden_reason,
  reply: r.provider_reply,
  createdAt: r.created_at,
  openReports,
});

export async function listReviews(filter: ReviewFilter, page: number): Promise<Paged<AdminReviewRow>> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  // Reviews with an unhandled report, for the "Reported" tab and the counts.
  const { data: reported } = await supabase.from("reports").select("review_id").not("review_id", "is", null).in("status", ["open", "in_review"]);
  const openCounts = new Map<string, number>();
  for (const r of reported ?? []) if (r.review_id) openCounts.set(r.review_id, (openCounts.get(r.review_id) ?? 0) + 1);

  let query = supabase.from("reviews").select(REVIEW_SELECT, { count: "exact" });
  if (filter === "hidden") query = query.eq("is_hidden", true);
  if (filter === "low") query = query.lte("rating", 2);
  if (filter === "reported") query = query.in("id", openCounts.size ? [...openCounts.keys()] : ["00000000-0000-0000-0000-000000000000"]);
  const [from, to] = range(page);
  const { data, count, error } = await query.order("created_at", { ascending: false }).range(from, to);
  if (error) throw new Error("Could not load reviews.");
  const rows = (data ?? []) as ReviewRaw[];
  const names = await displayNames(rows.flatMap((r) => [r.customer_id, r.provider_id]));
  return paged(rows.map((r) => toReview(r, names, openCounts.get(r.id) ?? 0)), count ?? 0, page);
}

// ---------------------------------------------------------------------------
// Bookings (area only: exact home addresses are never loaded here)
// ---------------------------------------------------------------------------
const BOOKING_SELECT =
  "id, customer_id, provider_id, status, payment_status, engagement_type, pricing_unit, quantity, total_price_pkr, starts_at, ends_at, area_name, created_at, cancellation_reason, dispute_reason, service_categories(name), cities(name)";
type BookingRaw = {
  id: string;
  customer_id: string;
  provider_id: string;
  status: Enums<"booking_status">;
  payment_status: Enums<"payment_status">;
  engagement_type: Enums<"engagement_type">;
  pricing_unit: Enums<"pricing_unit">;
  quantity: number;
  total_price_pkr: number;
  starts_at: string;
  ends_at: string | null;
  area_name: string;
  created_at: string;
  cancellation_reason: string | null;
  dispute_reason: string | null;
  service_categories: { name: string } | null;
  cities: { name: string } | null;
};
export type AdminBookingRow = {
  id: string;
  customerId: string;
  customerName: string;
  providerId: string;
  providerName: string;
  status: Enums<"booking_status">;
  paymentStatus: Enums<"payment_status">;
  engagementType: Enums<"engagement_type">;
  category: string;
  totalPricePkr: number;
  startsAt: string;
  endsAt: string | null;
  area: string;
  createdAt: string;
  cancellationReason: string | null;
  disputeReason: string | null;
};
const toBooking = (b: BookingRaw, names: Map<string, string>): AdminBookingRow => ({
  id: b.id,
  customerId: b.customer_id,
  customerName: names.get(b.customer_id) ?? "Unknown user",
  providerId: b.provider_id,
  providerName: names.get(b.provider_id) ?? "Unknown user",
  status: b.status,
  paymentStatus: b.payment_status,
  engagementType: b.engagement_type,
  category: b.service_categories?.name ?? "—",
  totalPricePkr: b.total_price_pkr,
  startsAt: b.starts_at,
  endsAt: b.ends_at,
  area: [b.area_name, b.cities?.name].filter(Boolean).join(", "),
  createdAt: b.created_at,
  cancellationReason: b.cancellation_reason,
  disputeReason: b.dispute_reason,
});

export async function listBookings(f: BookingFilters): Promise<Paged<AdminBookingRow>> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  let query = supabase.from("bookings").select(BOOKING_SELECT, { count: "exact" });
  if (f.status) query = query.eq("status", f.status);
  if (f.payment) query = query.eq("payment_status", f.payment);
  if (f.kind === "one_time") query = query.eq("engagement_type", "one_time");
  if (f.kind === "employment") query = query.neq("engagement_type", "one_time");
  // f.user is a validated uuid, so it is safe inside the or= filter.
  if (f.user) query = query.or(`customer_id.eq.${f.user},provider_id.eq.${f.user}`);
  const [from, to] = range(f.page);
  const { data, count, error } = await query.order("created_at", { ascending: false }).range(from, to);
  if (error) throw new Error("Could not load bookings.");
  const rows = (data ?? []) as unknown as BookingRaw[];
  const names = await displayNames(rows.flatMap((b) => [b.customer_id, b.provider_id]));
  return paged(rows.map((b) => toBooking(b, names)), count ?? 0, f.page);
}

export type AdminBookingDetail = AdminBookingRow & { reports: AdminReportRow[]; audit: AuditRow[] };

export async function getBooking(bookingId: string): Promise<AdminBookingDetail | null> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  const [{ data: b }, { data: reports }, { data: audit }] = await Promise.all([
    supabase.from("bookings").select(BOOKING_SELECT).eq("id", bookingId).maybeSingle(),
    supabase.from("reports").select(REPORT_SELECT).eq("booking_id", bookingId).order("created_at"),
    supabase.from("admin_audit_logs").select(AUDIT_SELECT).eq("target_table", "bookings").eq("target_id", bookingId).order("id", { ascending: false }),
  ]);
  if (!b) return null;
  const booking = b as unknown as BookingRaw;
  const reportRows = (reports ?? []) as ReportRaw[];
  const names = await displayNames([
    booking.customer_id,
    booking.provider_id,
    ...reportRows.flatMap((r) => [r.reporter_id, r.reported_user_id, r.handled_by]),
    ...(audit ?? []).map((a) => a.admin_id),
  ]);
  return {
    ...toBooking(booking, names),
    reports: reportRows.map((r) => toReport(r, names)),
    audit: (audit ?? []).map((a) => toAudit(a, names)),
  };
}

// ---------------------------------------------------------------------------
// Audit log
// ---------------------------------------------------------------------------
const AUDIT_SELECT = "id, admin_id, action, target_table, target_id, before_data, after_data, reason, created_at";
type AuditRaw = {
  id: number;
  admin_id: string | null;
  action: string;
  target_table: string;
  target_id: string;
  before_data: Json | null;
  after_data: Json | null;
  reason: string | null;
  created_at: string;
};
export type AuditRow = {
  id: number;
  adminId: string | null;
  adminName: string;
  action: string;
  targetTable: string;
  targetId: string;
  change: string | null;
  reason: string | null;
  createdAt: string;
};

const toAudit = (a: AuditRaw, names: Map<string, string>): AuditRow => ({
  id: a.id,
  adminId: a.admin_id,
  adminName: a.admin_id ? (names.get(a.admin_id) ?? "Unknown admin") : "System",
  action: a.action,
  targetTable: a.target_table,
  targetId: a.target_id,
  change: summariseChange(a.before_data, a.after_data),
  reason: a.reason,
  createdAt: a.created_at,
});

export async function listAuditLogs(f: AuditFilters): Promise<Paged<AuditRow>> {
  await requireRole(["admin"]);
  const supabase = await createClient();
  let query = supabase.from("admin_audit_logs").select(AUDIT_SELECT, { count: "exact" });
  if (f.area) query = query.like("action", `${f.area}.%`);
  if (f.target) query = query.eq("target_id", f.target);
  const [from, to] = range(f.page);
  const { data, count, error } = await query.order("id", { ascending: false }).range(from, to);
  if (error) throw new Error("Could not load the audit log.");
  const rows = (data ?? []) as AuditRaw[];
  const names = await displayNames(rows.map((a) => a.admin_id));
  return paged(rows.map((a) => toAudit(a, names)), count ?? 0, f.page);
}

export async function recentAudit(limit = 8): Promise<AuditRow[]> {
  return (await listAuditLogs({ area: undefined, target: undefined, page: 1 })).rows.slice(0, limit);
}
