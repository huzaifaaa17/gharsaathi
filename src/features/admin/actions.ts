"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/session";
import { dbFailure, invalid, type ActionResult } from "@/lib/action-result";
import type { AppRole } from "@/lib/auth/roles";
import {
  cancelBookingSchema,
  categoryActiveSchema,
  listingBlockSchema,
  paymentStatusSchema,
  reportUpdateSchema,
  revokeIdentitySchema,
  serviceDisableSchema,
  reviewHiddenSchema,
  setRoleSchema,
  suspendSchema,
  type PaymentStatusInput,
  type ReasonInput,
  type ReportUpdateInput,
} from "./schemas";

/**
 * Admin Server Actions. Three layers check every call:
 *  1. requireRole(["admin"]) here (redirects anyone else),
 *  2. Zod validation here (ids, enums, reason length),
 *  3. the SECURITY DEFINER database function, which re-checks is_admin(),
 *     enforces the rules and writes the audit log row.
 * Ids are bound on the server (action.bind(null, id)); only the reason and
 * choices come from the form.
 */

const fieldErrors = (error: z.ZodError) => invalid(error.flatten().fieldErrors as Record<string, string[] | undefined>);

function refreshAdmin(...paths: string[]) {
  revalidatePath("/admin", "layout");
  for (const p of paths) revalidatePath(p);
}

export async function setRoleAction(userId: string, role: AppRole, grant: boolean, input: ReasonInput): Promise<ActionResult> {
  await requireRole(["admin"]);
  const parsed = setRoleSchema.safeParse({ userId, role, grant, reason: input?.reason });
  if (!parsed.success) return fieldErrors(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_role", {
    p_user_id: parsed.data.userId,
    p_role: parsed.data.role,
    p_grant: parsed.data.grant,
    p_reason: parsed.data.reason,
  });
  if (error) return dbFailure(error);
  refreshAdmin(`/admin/users/${userId}`);
  return { ok: true };
}

export async function setSuspendedAction(userId: string, suspend: boolean, input: ReasonInput): Promise<ActionResult> {
  await requireRole(["admin"]);
  const parsed = suspendSchema.safeParse({ userId, suspend, reason: input?.reason });
  if (!parsed.success) return fieldErrors(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_suspended", {
    p_user_id: parsed.data.userId,
    p_suspend: parsed.data.suspend,
    p_reason: parsed.data.reason,
  });
  if (error) return dbFailure(error);
  refreshAdmin(`/admin/users/${userId}`);
  return { ok: true };
}

export async function revokeIdentityAction(userId: string, input: ReasonInput): Promise<ActionResult> {
  await requireRole(["admin"]);
  const parsed = revokeIdentitySchema.safeParse({ userId, reason: input?.reason });
  if (!parsed.success) return fieldErrors(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_revoke_identity", { p_user_id: parsed.data.userId, p_reason: parsed.data.reason });
  if (error) return dbFailure(error);
  refreshAdmin(`/admin/users/${userId}`);
  return { ok: true };
}

export async function setListingBlockedAction(providerId: string, block: boolean, input: ReasonInput): Promise<ActionResult> {
  await requireRole(["admin"]);
  const parsed = listingBlockSchema.safeParse({ providerId, block, reason: input?.reason });
  if (!parsed.success) return fieldErrors(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_listing_blocked", {
    p_provider_id: parsed.data.providerId,
    p_block: parsed.data.block,
    p_reason: parsed.data.reason,
  });
  if (error) return dbFailure(error);
  refreshAdmin("/admin/listings", `/admin/users/${providerId}`);
  updateTag("featured-providers");
  revalidatePath("/find", "layout");
  return { ok: true };
}

/** Hide or restore a review. Hidden reviews stop counting towards the rating; the reviewer is notified. */
export async function setReviewHiddenAction(reviewId: string, hidden: boolean, input: ReasonInput): Promise<ActionResult> {
  await requireRole(["admin"]);
  const parsed = reviewHiddenSchema.safeParse({ reviewId, hidden, reason: input?.reason });
  if (!parsed.success) return fieldErrors(parsed.error);
  const supabase = await createClient();
  const { data: review } = await supabase.from("reviews").select("provider_id").eq("id", parsed.data.reviewId).maybeSingle();
  const { error } = await supabase.rpc("admin_set_review_hidden", {
    p_review_id: parsed.data.reviewId,
    p_hidden: parsed.data.hidden,
    p_reason: parsed.data.reason,
  });
  if (error) return dbFailure(error, { P0002: "Review not found." });
  refreshAdmin("/admin/reviews", "/admin/reports");
  if (review) revalidatePath(`/providers/${review.provider_id}`);
  updateTag("featured-providers");
  return { ok: true };
}

export async function setServiceDisabledAction(serviceId: string, disable: boolean, input: ReasonInput): Promise<ActionResult> {
  await requireRole(["admin"]);
  const parsed = serviceDisableSchema.safeParse({ serviceId, disable, reason: input?.reason });
  if (!parsed.success) return fieldErrors(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_service_disabled", {
    p_service_id: parsed.data.serviceId,
    p_disable: parsed.data.disable,
    p_reason: parsed.data.reason,
  });
  if (error) return dbFailure(error);
  refreshAdmin("/admin/services");
  revalidatePath("/find", "layout");
  updateTag("featured-providers");
  return { ok: true };
}

/** Category on/off. Admin RLS allows the update; a trigger writes the audit row. */
export async function setCategoryActiveAction(categoryId: number, active: boolean): Promise<ActionResult> {
  await requireRole(["admin"]);
  const parsed = categoryActiveSchema.safeParse({ categoryId, active });
  if (!parsed.success) return fieldErrors(parsed.error);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("service_categories")
    .update({ is_active: parsed.data.active })
    .eq("id", parsed.data.categoryId)
    .select("id");
  if (error) return dbFailure(error);
  if (!data?.length) return { ok: false, error: "Category not found." };
  updateTag("service-categories");
  updateTag("featured-providers");
  refreshAdmin("/admin/services");
  revalidatePath("/find", "layout");
  return { ok: true };
}

export async function cancelBookingAction(bookingId: string, input: ReasonInput): Promise<ActionResult> {
  await requireRole(["admin"]);
  const parsed = cancelBookingSchema.safeParse({ bookingId, reason: input?.reason });
  if (!parsed.success) return fieldErrors(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_cancel_booking", { p_booking_id: parsed.data.bookingId, p_reason: parsed.data.reason });
  if (error) return dbFailure(error);
  refreshAdmin("/admin/bookings", `/admin/bookings/${bookingId}`);
  return { ok: true };
}

export async function setPaymentStatusAction(bookingId: string, input: Omit<PaymentStatusInput, "bookingId">): Promise<ActionResult> {
  await requireRole(["admin"]);
  const parsed = paymentStatusSchema.safeParse({ bookingId, status: input?.status, reason: input?.reason });
  if (!parsed.success) return fieldErrors(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_payment_status", {
    p_booking_id: parsed.data.bookingId,
    p_status: parsed.data.status,
    p_reason: parsed.data.reason,
  });
  if (error) return dbFailure(error);
  refreshAdmin("/admin/bookings", `/admin/bookings/${bookingId}`);
  return { ok: true };
}

export async function updateReportAction(reportId: string, input: Omit<ReportUpdateInput, "reportId">): Promise<ActionResult> {
  await requireRole(["admin"]);
  const parsed = reportUpdateSchema.safeParse({ reportId, status: input?.status, note: input?.note });
  if (!parsed.success) return fieldErrors(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_update_report", {
    p_report_id: parsed.data.reportId,
    p_status: parsed.data.status,
    p_note: parsed.data.note,
  });
  if (error) return dbFailure(error);
  refreshAdmin("/admin/reports", `/admin/reports/${reportId}`);
  return { ok: true };
}

