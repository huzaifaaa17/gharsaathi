"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole, requireUser } from "@/lib/auth/session";
import { PROVIDER_ROLES } from "@/lib/auth/roles";
import { dbFailure, failure, invalid, type ActionResult } from "@/lib/action-result";
import {
  cancelSchema,
  employmentRequestSchema,
  followUpSchema,
  noticeSchema,
  oneTimeRequestSchema,
  packageRequestSchema,
  paymentSchema,
  rescheduleSchema,
  reviewSchema,
  type CancelInput,
  type EmploymentRequestInput,
  type FollowUpInput,
  type NoticeInput,
  type OneTimeRequestInput,
  type PackageRequestInput,
  type PaymentInput,
  type RescheduleInput,
  type ReviewInput,
} from "./schemas";

const BOOKING_ERRORS = {
  GS001: "Identity verification is required before booking. Verify your CNIC from your account page.",
  GS002: "This service is not available for booking right now.",
  "42501": "You are not allowed to do this, or the booking was not found.",
};

const refresh = (id?: string) => {
  revalidatePath("/customer", "layout");
  revalidatePath("/provider", "layout");
  if (id) {
    revalidatePath(`/customer/bookings/${id}`);
    revalidatePath(`/provider/bookings/${id}`);
  }
};

/**
 * Booking requests. Every rule (verified identities, provider eligibility for
 * the service, availability, time off, conflicts, prices) is enforced inside
 * the SECURITY DEFINER functions; prices are never taken from the browser.
 */
export async function requestBookingAction(input: OneTimeRequestInput): Promise<ActionResult<{ id: string }>> {
  await requireRole(["customer"]);
  const parsed = oneTimeRequestSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_booking", {
    p_service_id: d.serviceId,
    p_starts_at: d.startsAt,
    p_quantity: d.quantity,
    p_address_id: d.addressId,
    p_note: d.note || undefined,
  });
  if (error) return dbFailure(error, BOOKING_ERRORS);
  refresh();
  return { ok: true, data: { id: data } };
}

export async function requestPackageAction(input: PackageRequestInput): Promise<ActionResult<{ packageId: string }>> {
  await requireRole(["customer"]);
  const parsed = packageRequestSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_package_booking", {
    p_service_id: d.serviceId,
    p_session_starts: d.sessionStarts,
    p_address_id: d.addressId,
    p_note: d.note || undefined,
  });
  if (error) return dbFailure(error, BOOKING_ERRORS);
  refresh();
  return { ok: true, data: { packageId: data } };
}

export async function requestEmploymentAction(input: EmploymentRequestInput): Promise<ActionResult<{ id: string }>> {
  await requireRole(["customer"]);
  const parsed = employmentRequestSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_employment_request", {
    p_service_id: d.serviceId,
    p_start_date: d.startDate,
    p_end_date: d.endDate as string,
    p_working_days: d.workingDays,
    p_daily_start_time: d.dailyStartTime as string,
    p_daily_end_time: d.dailyEndTime as string,
    p_accommodation: d.accommodation,
    p_meals: d.meals,
    p_duties: d.duties,
    p_trial_period_days: d.trialPeriodDays,
    p_notice_period_days: d.noticePeriodDays,
    p_address_id: d.addressId,
    p_note: d.note || undefined,
    p_weekly_holiday: d.weeklyHoliday ?? undefined,
    p_room_details: d.roomDetails || undefined,
    p_food_details: d.foodDetails || undefined,
    p_annual_leave_days: d.annualLeaveDays,
  });
  if (error) return dbFailure(error, BOOKING_ERRORS);
  refresh();
  return { ok: true, data: { id: data } };
}

/** Provider accepts or declines (a package is answered as a whole). */
export async function respondToBookingAction(bookingId: string, accept: boolean, note?: string): Promise<ActionResult<{ status: string }>> {
  await requireRole(PROVIDER_ROLES);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("respond_to_booking", {
    p_booking_id: bookingId,
    p_accept: accept,
    p_note: note?.trim() ? note.trim().slice(0, 500) : undefined,
  });
  if (error) {
    return dbFailure(error, {
      ...BOOKING_ERRORS,
      GS001: "Both identities must be verified to accept. Check your verification status.",
      GS002: "You are not currently eligible to provide this service (verification or credentials needed).",
      GS003: "This booking overlaps your time off. Remove the time off first or decline.",
      GS004: "You already have an accepted booking at this time.",
    });
  }
  refresh(bookingId);
  if (data === "expired") return failure("This request had already expired, so it was not accepted.");
  return { ok: true, data: { status: data } };
}

export async function cancelBookingAction(input: CancelInput): Promise<ActionResult> {
  await requireUser();
  const parsed = cancelSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_booking", { p_booking_id: parsed.data.bookingId, p_reason: parsed.data.reason });
  if (error) return dbFailure(error, BOOKING_ERRORS);
  refresh(parsed.data.bookingId);
  return { ok: true };
}

export async function cancelPackageAction(packageId: string, reason: string): Promise<ActionResult<{ cancelled: number }>> {
  await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("cancel_package", { p_package_id: packageId, p_reason: reason.trim().slice(0, 500) });
  if (error) return dbFailure(error, BOOKING_ERRORS);
  refresh();
  return { ok: true, data: { cancelled: data } };
}

export async function completeBookingAction(bookingId: string): Promise<ActionResult> {
  await requireRole(PROVIDER_ROLES);
  const supabase = await createClient();
  const { error } = await supabase.rpc("complete_booking", { p_booking_id: bookingId });
  if (error) return dbFailure(error, BOOKING_ERRORS);
  refresh(bookingId);
  return { ok: true };
}

export async function proposeRescheduleAction(input: RescheduleInput): Promise<ActionResult<{ result: string }>> {
  await requireUser();
  const parsed = rescheduleSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("propose_reschedule", {
    p_booking_id: parsed.data.bookingId,
    p_new_starts_at: parsed.data.startsAt,
    p_note: parsed.data.note || undefined,
  });
  if (error) return dbFailure(error, BOOKING_ERRORS);
  refresh(parsed.data.bookingId);
  return { ok: true, data: { result: data } };
}

export async function respondToRescheduleAction(bookingId: string, accept: boolean): Promise<ActionResult<{ result: string }>> {
  await requireUser();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("respond_to_reschedule", { p_booking_id: bookingId, p_accept: accept });
  if (error) return dbFailure(error, { ...BOOKING_ERRORS, GS004: "The provider is already booked at the proposed time." });
  refresh(bookingId);
  return { ok: true, data: { result: data } };
}

export async function requestFollowUpAction(input: FollowUpInput): Promise<ActionResult<{ id: string }>> {
  await requireRole(["customer"]);
  const parsed = followUpSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("request_follow_up", {
    p_booking_id: parsed.data.bookingId,
    p_starts_at: parsed.data.startsAt,
    p_note: parsed.data.note || undefined,
  });
  if (error) return dbFailure(error, BOOKING_ERRORS);
  refresh(parsed.data.bookingId);
  return { ok: true, data: { id: data } };
}

export async function giveNoticeAction(input: NoticeInput): Promise<ActionResult> {
  await requireUser();
  const parsed = noticeSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const supabase = await createClient();
  const { error } = await supabase.rpc("give_employment_notice", {
    p_booking_id: parsed.data.bookingId,
    p_last_day: parsed.data.lastDay,
    p_reason: parsed.data.reason,
  });
  if (error) return dbFailure(error, BOOKING_ERRORS);
  refresh(parsed.data.bookingId);
  return { ok: true };
}

export async function setPaymentStatusAction(input: PaymentInput): Promise<ActionResult> {
  await requireUser();
  const parsed = paymentSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_booking_payment_status", {
    p_booking_id: parsed.data.bookingId,
    p_status: parsed.data.status,
    p_reason: parsed.data.reason || undefined,
  });
  if (error) return dbFailure(error, BOOKING_ERRORS);
  refresh(parsed.data.bookingId);
  return { ok: true };
}

export async function submitReviewAction(input: ReviewInput): Promise<ActionResult> {
  await requireRole(["customer"]);
  const parsed = reviewSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const supabase = await createClient();
  const { error } = await supabase.rpc("submit_review", {
    p_booking_id: parsed.data.bookingId,
    p_rating: parsed.data.rating,
    p_comment: parsed.data.comment || undefined,
  });
  if (error) return dbFailure(error, { ...BOOKING_ERRORS, "23505": "You have already reviewed this booking." });
  refresh(parsed.data.bookingId);
  revalidatePath("/providers", "layout");
  return { ok: true };
}
