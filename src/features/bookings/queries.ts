import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { ACCOUNT_STATUS_COLUMNS, accountStatus, type AccountStatus } from "@/lib/account-status";
import { avatarUrl } from "@/lib/supabase/public";
import { requireUser } from "@/lib/auth/session";
import type { EngagementType, PricingUnit } from "@/features/services/labels";
import type { BookingRole, BookingStatus, PaymentStatus } from "./status";

export type BookingSummary = {
  id: string;
  status: BookingStatus;
  engagementType: EngagementType;
  pricingUnit: PricingUnit;
  categoryName: string;
  isHealthcare: boolean;
  serviceTitle: string | null;
  startsAt: string;
  endsAt: string | null;
  quantity: number;
  unitPricePkr: number;
  totalPricePkr: number;
  responseDueAt: string;
  packageId: string | null;
  followUpOf: string | null;
  proposedStartsAt: string | null;
  proposedEndsAt: string | null;
  proposedBy: string | null;
  proposalNote: string | null;
  rescheduleCount: number;
  paymentStatus: PaymentStatus;
  createdAt: string;
  cityName: string | null;
  areaName: string;
  customerId: string;
  providerId: string;
  counterpartId: string;
  counterpartName: string;
  counterpartAvatarUrl: string | null;
  /** "suspended" / "deleted" are shown next to the name. */
  counterpartStatus: AccountStatus;
};

export type EmploymentTerms = {
  startDate: string;
  endDate: string | null;
  workingDays: number[];
  weeklyHoliday: number | null;
  dailyStartTime: string | null;
  dailyEndTime: string | null;
  monthlySalaryPkr: number;
  accommodationProvided: boolean;
  roomDetails: string | null;
  mealsProvided: boolean;
  foodDetails: string | null;
  duties: string;
  trialPeriodDays: number;
  noticePeriodDays: number;
  annualLeaveDays: number;
  customerAgreedAt: string | null;
  providerAgreedAt: string | null;
  terminatedBy: string | null;
  terminationReason: string | null;
  noticeGivenAt: string | null;
  fromJobPost: boolean;
};

export type BookingDetail = BookingSummary & {
  customerNote: string | null;
  providerNote: string | null;
  respondedAt: string | null;
  cancelledAt: string | null;
  cancelledBy: string | null;
  cancellationReason: string | null;
  completedAt: string | null;
  disputeReason: string | null;
  employment: EmploymentTerms | null;
  /** Visible to the customer always and to the provider once accepted (RLS). */
  address: { label: string; addressLine: string; areaName: string; cityName: string; landmark: string | null } | null;
  packageSessions: { id: string; startsAt: string; status: BookingStatus }[];
  review: { rating: number; comment: string | null } | null;
  household: { householdSize: number | null; hasElderly: boolean; hasChildren: boolean; hasPets: boolean; careNotes: string | null } | null;
};

const SUMMARY_COLUMNS =
  "id, status, engagement_type, pricing_unit, starts_at, ends_at, quantity, unit_price_pkr, total_price_pkr, response_due_at, package_id, follow_up_of, proposed_starts_at, proposed_ends_at, proposed_by, proposal_note, reschedule_count, payment_status, created_at, area_name, customer_id, provider_id, service_categories(name, is_healthcare), provider_services(title), cities(name)";

type SummaryRow = {
  id: string;
  status: BookingStatus;
  engagement_type: EngagementType;
  pricing_unit: PricingUnit;
  starts_at: string;
  ends_at: string | null;
  quantity: number;
  unit_price_pkr: number;
  total_price_pkr: number;
  response_due_at: string;
  package_id: string | null;
  follow_up_of: string | null;
  proposed_starts_at: string | null;
  proposed_ends_at: string | null;
  proposed_by: string | null;
  proposal_note: string | null;
  reschedule_count: number;
  payment_status: PaymentStatus;
  created_at: string;
  area_name: string;
  customer_id: string;
  provider_id: string;
  service_categories: { name: string; is_healthcare: boolean } | null;
  provider_services: { title: string } | null;
  cities: { name: string } | null;
};

type Person = { name: string; avatar: string | null; status: AccountStatus };

async function namesFor(ids: string[]): Promise<Map<string, Person>> {
  if (!ids.length) return new Map();
  const supabase = await createClient();
  // RLS: only booking / conversation counterparts and public providers are readable.
  const { data } = await supabase
    .from("profiles")
    .select(`id, display_name, avatar_path, ${ACCOUNT_STATUS_COLUMNS}`)
    .in("id", [...new Set(ids)]);
  return new Map((data ?? []).map((p) => [p.id, { name: p.display_name, avatar: avatarUrl(p.avatar_path), status: accountStatus(p) }]));
}

function toSummary(r: SummaryRow, userId: string, names: Map<string, Person>): BookingSummary {
  const counterpartId = r.customer_id === userId ? r.provider_id : r.customer_id;
  const who = names.get(counterpartId);
  return {
    id: r.id,
    status: r.status,
    engagementType: r.engagement_type,
    pricingUnit: r.pricing_unit,
    categoryName: r.service_categories?.name ?? "Service",
    isHealthcare: r.service_categories?.is_healthcare ?? false,
    serviceTitle: r.provider_services?.title ?? null,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    quantity: Number(r.quantity),
    unitPricePkr: r.unit_price_pkr,
    totalPricePkr: r.total_price_pkr,
    responseDueAt: r.response_due_at,
    packageId: r.package_id,
    followUpOf: r.follow_up_of,
    proposedStartsAt: r.proposed_starts_at,
    proposedEndsAt: r.proposed_ends_at,
    proposedBy: r.proposed_by,
    proposalNote: r.proposal_note,
    rescheduleCount: r.reschedule_count,
    paymentStatus: r.payment_status,
    createdAt: r.created_at,
    cityName: r.cities?.name ?? null,
    areaName: r.area_name,
    customerId: r.customer_id,
    providerId: r.provider_id,
    counterpartId,
    counterpartName: who?.name ?? "GharSaathi user",
    counterpartAvatarUrl: who?.avatar ?? null,
    counterpartStatus: who?.status ?? "active",
  };
}

export type BookingScope = "requests" | "upcoming" | "past" | "all";

/** The user's bookings in one role (RLS also limits rows to participants). */
export async function listMyBookings(role: BookingRole, scope: BookingScope = "all"): Promise<BookingSummary[]> {
  const user = await requireUser();
  const supabase = await createClient();
  const now = new Date().toISOString();
  let q = supabase
    .from("bookings")
    .select(SUMMARY_COLUMNS)
    .eq(role === "customer" ? "customer_id" : "provider_id", user.id);
  if (scope === "requests") q = q.eq("status", "pending").gt("response_due_at", now).order("starts_at");
  else if (scope === "upcoming") q = q.eq("status", "confirmed").or(`ends_at.is.null,ends_at.gt.${now}`).order("starts_at");
  else if (scope === "past") q = q.in("status", ["completed", "cancelled", "rejected", "expired"]).order("starts_at", { ascending: false });
  else q = q.order("starts_at", { ascending: false });
  const { data } = await q.limit(100).returns<SummaryRow[]>();
  const rows = data ?? [];
  const names = await namesFor(rows.map((r) => (role === "customer" ? r.provider_id : r.customer_id)));
  return rows.map((r) => toSummary(r, user.id, names));
}

/** Counts for dashboard tiles. */
export async function bookingCounts(role: BookingRole): Promise<{ requests: number; upcoming: number; proposals: number }> {
  const user = await requireUser();
  const supabase = await createClient();
  const now = new Date().toISOString();
  const col = role === "customer" ? "customer_id" : "provider_id";
  const [requests, upcoming, proposals] = await Promise.all([
    supabase.from("bookings").select("id", { count: "exact", head: true }).eq(col, user.id).eq("status", "pending").gt("response_due_at", now),
    supabase.from("bookings").select("id", { count: "exact", head: true }).eq(col, user.id).eq("status", "confirmed").or(`ends_at.is.null,ends_at.gt.${now}`),
    supabase.from("bookings").select("id", { count: "exact", head: true }).eq(col, user.id).in("status", ["pending", "confirmed"]).not("proposed_by", "is", null).neq("proposed_by", user.id),
  ]);
  return { requests: requests.count ?? 0, upcoming: upcoming.count ?? 0, proposals: proposals.count ?? 0 };
}

export const getBooking = cache(async (bookingId: string): Promise<BookingDetail | null> => {
  const user = await requireUser();
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) return null;
  const supabase = await createClient();
  const { data: r } = await supabase
    .from("bookings")
    .select(
      `${SUMMARY_COLUMNS}, customer_note, provider_note, responded_at, cancelled_at, cancelled_by, cancellation_reason, completed_at, dispute_reason, address_id,
       employment_details(start_date, end_date, working_days, weekly_holiday, daily_start_time, daily_end_time, monthly_salary_pkr, accommodation_provided, room_details, meals_provided, food_details, duties, trial_period_days, notice_period_days, annual_leave_days, customer_agreed_at, provider_agreed_at, terminated_by, termination_reason, notice_given_at, job_application_id)`,
    )
    .eq("id", bookingId)
    .maybeSingle()
    .returns<
      SummaryRow & {
        customer_note: string | null;
        provider_note: string | null;
        responded_at: string | null;
        cancelled_at: string | null;
        cancelled_by: string | null;
        cancellation_reason: string | null;
        completed_at: string | null;
        dispute_reason: string | null;
        address_id: string;
        employment_details: {
          start_date: string;
          end_date: string | null;
          working_days: number[];
          weekly_holiday: number | null;
          daily_start_time: string | null;
          daily_end_time: string | null;
          monthly_salary_pkr: number;
          accommodation_provided: boolean;
          room_details: string | null;
          meals_provided: boolean;
          food_details: string | null;
          duties: string;
          trial_period_days: number;
          notice_period_days: number;
          annual_leave_days: number;
          customer_agreed_at: string | null;
          provider_agreed_at: string | null;
          terminated_by: string | null;
          termination_reason: string | null;
          notice_given_at: string | null;
          job_application_id: string | null;
        } | null;
      }
    >();
  if (!r) return null;

  const isCustomer = r.customer_id === user.id;
  const [names, address, pkg, review, household] = await Promise.all([
    namesFor([isCustomer ? r.provider_id : r.customer_id]),
    supabase.from("addresses").select("label, address_line, area_name, landmark, cities(name)").eq("id", r.address_id).maybeSingle(),
    r.package_id
      ? supabase.from("bookings").select("id, starts_at, status").eq("package_id", r.package_id).order("starts_at")
      : Promise.resolve({ data: [] as { id: string; starts_at: string; status: BookingStatus }[] }),
    supabase.from("reviews").select("rating, comment").eq("booking_id", r.id).maybeSingle(),
    !isCustomer && r.status === "confirmed"
      ? supabase
          .from("seeker_profiles")
          .select("household_size, has_elderly, has_children, has_pets, care_notes")
          .eq("user_id", r.customer_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const e = r.employment_details;
  return {
    ...toSummary(r, user.id, names),
    customerNote: r.customer_note,
    providerNote: r.provider_note,
    respondedAt: r.responded_at,
    cancelledAt: r.cancelled_at,
    cancelledBy: r.cancelled_by,
    cancellationReason: r.cancellation_reason,
    completedAt: r.completed_at,
    disputeReason: r.dispute_reason,
    employment: e
      ? {
          startDate: e.start_date,
          endDate: e.end_date,
          workingDays: e.working_days,
          weeklyHoliday: e.weekly_holiday,
          dailyStartTime: e.daily_start_time,
          dailyEndTime: e.daily_end_time,
          monthlySalaryPkr: e.monthly_salary_pkr,
          accommodationProvided: e.accommodation_provided,
          roomDetails: e.room_details,
          mealsProvided: e.meals_provided,
          foodDetails: e.food_details,
          duties: e.duties,
          trialPeriodDays: e.trial_period_days,
          noticePeriodDays: e.notice_period_days,
          annualLeaveDays: e.annual_leave_days,
          customerAgreedAt: e.customer_agreed_at,
          providerAgreedAt: e.provider_agreed_at,
          terminatedBy: e.terminated_by,
          terminationReason: e.termination_reason,
          noticeGivenAt: e.notice_given_at,
          fromJobPost: !!e.job_application_id,
        }
      : null,
    address: address.data
      ? {
          label: address.data.label,
          addressLine: address.data.address_line,
          areaName: address.data.area_name,
          cityName: address.data.cities?.name ?? "",
          landmark: address.data.landmark,
        }
      : null,
    packageSessions: (pkg.data ?? []).map((s) => ({ id: s.id, startsAt: s.starts_at, status: s.status })),
    review: review.data ? { rating: review.data.rating, comment: review.data.comment } : null,
    household: household.data
      ? {
          householdSize: household.data.household_size,
          hasElderly: household.data.has_elderly,
          hasChildren: household.data.has_children,
          hasPets: household.data.has_pets,
          careNotes: household.data.care_notes,
        }
      : null,
  };
});
