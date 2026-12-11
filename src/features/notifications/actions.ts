"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import { dbFailure, failure, type ActionResult } from "@/lib/action-result";

const idSchema = z.number().int().positive();

/** Marks one of the user's notifications read. RLS + column grant: read_at on own rows only. */
export async function markNotificationReadAction(id: number): Promise<ActionResult> {
  const user = await requireUser();
  if (!idSchema.safeParse(id).success) return failure("Notification not found.");
  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", user.id)
    .is("read_at", null);
  if (error) return dbFailure(error);
  revalidatePath("/notifications");
  return { ok: true };
}

export async function markAllNotificationsReadAction(): Promise<ActionResult> {
  const user = await requireUser();
  const supabase = await createClient();
  const { error } = await supabase
    .from("notifications")
    .update({ read_at: new Date().toISOString() })
    .eq("user_id", user.id)
    .is("read_at", null);
  if (error) return dbFailure(error);
  revalidatePath("/notifications");
  return { ok: true };
}

export async function deleteNotificationAction(id: number): Promise<ActionResult> {
  const user = await requireUser();
  if (!idSchema.safeParse(id).success) return failure("Notification not found.");
  const supabase = await createClient();
  const { error } = await supabase.from("notifications").delete().eq("id", id).eq("user_id", user.id);
  if (error) return dbFailure(error);
  revalidatePath("/notifications");
  return { ok: true };
}
