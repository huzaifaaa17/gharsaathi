"use server";

import { revalidatePath, updateTag } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/session";
import { dbFailure, invalid, type ActionResult } from "@/lib/action-result";
import type { AppRole } from "@/lib/auth/roles";
import { groupFilesByBucket } from "@/features/account/schemas";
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
  suspendFormSchema,
  suspensionEnd,
  adminDeleteSchema,
  type AdminDeleteInput,
  type SuspendFormInput,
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

/**
 * Suspends an account for a period (or until reinstated). The database also
 * bans the login for the same period and signs the person out everywhere.
 */
export async function suspendUserAction(userId: string, input: SuspendFormInput): Promise<ActionResult> {
  await requireRole(["admin"]);
  const ids = suspendSchema.safeParse({ userId, suspend: true, reason: input?.reason });
  const form = suspendFormSchema.safeParse(input);
  if (!form.success) return fieldErrors(form.error);
  if (!ids.success) return fieldErrors(ids.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_suspended", {
    p_user_id: ids.data.userId,
    p_suspend: true,
    p_reason: form.data.reason,
    p_until: suspensionEnd(form.data) ?? undefined,
  });
  if (error) return dbFailure(error, { P0002: "User not found." });
  refreshPerson(userId);
  return { ok: true };
}

/** Ends a suspension early and lifts the login ban. */
export async function reinstateUserAction(userId: string, input: ReasonInput): Promise<ActionResult> {
  await requireRole(["admin"]);
  const parsed = suspendSchema.safeParse({ userId, suspend: false, reason: input?.reason });
  if (!parsed.success) return fieldErrors(parsed.error);
  const supabase = await createClient();
  const { error } = await supabase.rpc("admin_set_suspended", {
    p_user_id: parsed.data.userId,
    p_suspend: false,
    p_reason: parsed.data.reason,
  });
  if (error) return dbFailure(error, { P0002: "User not found." });
  refreshPerson(userId);
  return { ok: true };
}

/**
 * Deletes another person's account. The database function checks the admin,
 * the typed name and the reason, cancels unfinished bookings and jobs
 * (notifying the other side), erases personal data, closes the login and
 * writes the audit entry. Files cannot be removed from SQL, so they are
 * removed here with the admin's session (a Storage policy allows admins to
 * delete files only in folders of deleted accounts).
 */
export async function adminDeleteAccountAction(userId: string, input: AdminDeleteInput): Promise<ActionResult> {
  await requireRole(["admin"]);
  const id = z.string().uuid().safeParse(userId);
  const parsed = adminDeleteSchema.safeParse(input);
  if (!parsed.success) return fieldErrors(parsed.error);
  if (!id.success) return invalid({ confirmName: ["Invalid account."] });
  const supabase = await createClient();
  const { data: files, error } = await supabase.rpc("admin_delete_account", {
    p_user_id: id.data,
    p_confirm_name: parsed.data.confirmName,
    p_reason: parsed.data.reason,
  });
  if (error) return dbFailure(error, { P0002: "User not found." });

  // Best effort: the account is already deleted; a file that could not be
  // removed stays in a private bucket that only admins can read.
  for (const [bucket, paths] of groupFilesByBucket(files ?? [])) {
    const { error: removeError } = await supabase.storage.from(bucket).remove(paths);
    if (removeError) console.error("Admin account deletion: could not remove files", bucket, paths.length);
  }
  refreshPerson(userId);
  revalidatePath("/admin/bookings");
  return { ok: true };
}

/** A person's status changed: refresh admin pages and the places others see them. */
function refreshPerson(userId: string) {
  refreshAdmin(`/admin/users/${userId}`, "/admin/users");
  revalidatePath(`/providers/${userId}`);
  revalidatePath("/find", "layout");
  updateTag("featured-providers");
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

