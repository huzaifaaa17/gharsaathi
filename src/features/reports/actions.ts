"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import { dbFailure, failure, invalid, type ActionResult } from "@/lib/action-result";
import { reportSchema, type ReportInput } from "./schemas";

/**
 * Files a report or complaint (about a person, booking, message or review).
 * RLS only allows reports as yourself, as "open", and about bookings and
 * messages you took part in or reviews you can see. Admins are notified.
 */
export async function fileReportAction(input: ReportInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = reportSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const d = parsed.data;
  if (d.reportedUserId === user.id) return failure("You cannot report yourself.");

  const supabase = await createClient();
  const { count } = await supabase
    .from("reports")
    .select("id", { count: "exact", head: true })
    .eq("reporter_id", user.id)
    .gte("created_at", new Date(Date.now() - 86_400_000).toISOString());
  if ((count ?? 0) >= 10) return failure("You have filed many reports today. Our team will get back to you.");

  const { error } = await supabase.from("reports").insert({
    reporter_id: user.id,
    booking_id: d.bookingId ?? null,
    reported_user_id: d.reportedUserId ?? null,
    review_id: d.reviewId ?? null,
    message_id: d.messageId ?? null,
    reason: d.reason,
    details: d.details,
  });
  if (error) return dbFailure(error, { "42501": "You can only report bookings, messages and reviews you can see." });
  revalidatePath("/account/safety");
  return { ok: true };
}
