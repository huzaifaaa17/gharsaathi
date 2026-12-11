"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireRole } from "@/lib/auth/session";
import { dbFailure, failure, type ActionResult } from "@/lib/action-result";

/** Saves or removes a provider (RLS: own rows; only public providers can be saved). */
export async function setFavouriteAction(providerId: string, saved: boolean): Promise<ActionResult> {
  const user = await requireRole(["customer"]);
  if (!z.string().uuid().safeParse(providerId).success) return failure("Invalid provider.");
  const supabase = await createClient();
  const { error } = saved
    ? await supabase.from("favourites").upsert({ user_id: user.id, provider_id: providerId }, { onConflict: "user_id,provider_id", ignoreDuplicates: true })
    : await supabase.from("favourites").delete().eq("user_id", user.id).eq("provider_id", providerId);
  if (error) return dbFailure(error, { "42501": "This provider cannot be saved right now." });
  revalidatePath("/customer/favourites");
  revalidatePath(`/providers/${providerId}`);
  return { ok: true };
}
