"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/session";
import { dbFailure, failure, invalid, type ActionResult } from "@/lib/action-result";
import type { Enums } from "@/types/database";
import { applySchema, jobPostSchema, offerSchema, type ApplyInput, type JobPostInput, type OfferInput } from "./schemas";

const JOB_ERRORS = {
  GS001: "Identity verification is required first. Verify your CNIC from your account page.",
  "42501": "You are not allowed to do this, or the job post was not found.",
};

const refresh = () => {
  revalidatePath("/customer/jobs", "layout");
  revalidatePath("/provider/jobs", "layout");
  revalidatePath("/provider/bookings", "layout");
  revalidatePath("/customer/bookings", "layout");
};

/** Creates or edits a job post (customers with verified identity only). */
export async function saveJobPostAction(input: JobPostInput): Promise<ActionResult<{ id: string }>> {
  await requireRole(["customer"]);
  const parsed = jobPostSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_job_post", {
    p_id: d.id as string,
    p_title: d.title,
    p_category_ids: d.categoryIds,
    p_engagement_type: d.engagementType,
    p_monthly_salary: d.monthlySalary,
    p_city_id: d.cityId,
    p_area_name: d.areaName,
    p_working_days: d.workingDays,
    p_weekly_holiday: d.weeklyHoliday as number,
    p_daily_start_time: d.dailyStartTime as string,
    p_daily_end_time: d.dailyEndTime as string,
    p_accommodation: d.accommodation,
    p_room_details: d.roomDetails,
    p_meals: d.meals,
    p_food_details: d.foodDetails,
    p_start_date: d.startDate,
    p_duration_months: d.durationMonths as number,
    p_responsibilities: d.responsibilities,
  });
  if (error) return dbFailure(error, { ...JOB_ERRORS, "23514": "Some terms are not allowed together (check accommodation, hours and holiday)." });
  refresh();
  return { ok: true, data: { id: data } };
}

export async function closeJobPostAction(jobId: string): Promise<ActionResult> {
  await requireRole(["customer"]);
  const supabase = await createClient();
  const { error } = await supabase.rpc("close_job_post", { p_job_id: jobId });
  if (error) return dbFailure(error, JOB_ERRORS);
  refresh();
  return { ok: true };
}

export async function setApplicationStatusAction(applicationId: string, status: Enums<"job_application_status">): Promise<ActionResult> {
  await requireRole(["customer"]);
  if (!["applied", "shortlisted", "not_selected"].includes(status)) return failure("Invalid status.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_job_application_status", { p_application_id: applicationId, p_status: status });
  if (error) return dbFailure(error, JOB_ERRORS);
  refresh();
  return { ok: true };
}

/** An offer becomes a pending employment agreement the worker accepts or declines. */
export async function makeOfferAction(input: OfferInput): Promise<ActionResult<{ bookingId: string }>> {
  await requireRole(["customer"]);
  const parsed = offerSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const d = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("make_job_offer", {
    p_application_id: d.applicationId,
    p_address_id: d.addressId,
    p_monthly_salary: d.monthlySalary ?? undefined,
    p_start_date: d.startDate ?? undefined,
    p_note: d.note || undefined,
  });
  if (error) return dbFailure(error, { ...JOB_ERRORS, GS001: "This applicant's identity is not currently verified, so an offer cannot be made." });
  refresh();
  return { ok: true, data: { bookingId: data } };
}

/** Workers (house helpers with verified identity) apply to open jobs. */
export async function applyToJobAction(input: ApplyInput): Promise<ActionResult> {
  await requireRole(["house_helper"]);
  const parsed = applySchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const supabase = await createClient();
  const { error } = await supabase.rpc("apply_to_job", {
    p_job_id: parsed.data.jobId,
    p_cover_note: parsed.data.coverNote || undefined,
    p_expected_salary: parsed.data.expectedSalary ?? undefined,
  });
  if (error) return dbFailure(error, { ...JOB_ERRORS, "23505": "You have already applied to this job." });
  refresh();
  return { ok: true };
}

export async function withdrawApplicationAction(applicationId: string): Promise<ActionResult> {
  await requireRole(["house_helper"]);
  if (!z.string().uuid().safeParse(applicationId).success) return failure("Invalid application.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_job_application", { p_application_id: applicationId });
  if (error) return dbFailure(error, JOB_ERRORS);
  refresh();
  return { ok: true };
}
