"use server";

import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import { dbFailure, failure, invalid, type ActionResult } from "@/lib/action-result";
import { blockSchema, unblockSchema, type BlockInput } from "./schemas";

/** Blocks a person. The database enforces the block on chats, bookings and job applications. */
export async function blockUserAction(input: BlockInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = blockSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  if (parsed.data.userId === user.id) return failure("You cannot block yourself.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("block_user", { p_user_id: parsed.data.userId, p_reason: parsed.data.reason });
  if (error) return dbFailure(error, { P0002: "That person was not found." });
  revalidatePath("/account/safety");
  return { ok: true };
}

export async function unblockUserAction(input: { userId: string }): Promise<ActionResult> {
  await requireUser();
  const parsed = unblockSchema.safeParse(input);
  if (!parsed.success) return failure("That person was not found.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("unblock_user", { p_user_id: parsed.data.userId });
  if (error) return dbFailure(error);
  revalidatePath("/account/safety");
  return { ok: true };
}
