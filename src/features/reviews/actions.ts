"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/session";
import { PROVIDER_ROLES } from "@/lib/auth/roles";
import { dbFailure, invalid, type ActionResult } from "@/lib/action-result";
import { replySchema, type ReplyInput } from "./schemas";

/** A provider's public reply to a review about them (empty text removes it). */
export async function replyToReviewAction(input: ReplyInput): Promise<ActionResult> {
  const user = await requireRole(PROVIDER_ROLES);
  const parsed = replySchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const supabase = await createClient();
  const { error } = await supabase.rpc("reply_to_review", { p_review_id: parsed.data.reviewId, p_reply: parsed.data.reply });
  if (error) return dbFailure(error, { P0002: "Review not found." });
  revalidatePath("/provider/reviews");
  revalidatePath(`/providers/${user.id}`);
  return { ok: true };
}
