import "server-only";
import { createClient } from "@/lib/supabase/server";
import { getCurrentUser, requireUser } from "@/lib/auth/session";

export type BlockedUser = { userId: string; name: string; blockedAt: string };

/** People the signed-in user blocked (never other users' blocks). */
export async function getMyBlocks(): Promise<BlockedUser[]> {
  await requireUser();
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_my_blocks");
  return (data ?? []).map((b) => ({ userId: b.user_id, name: b.display_name, blockedAt: b.blocked_at }));
}

/** Ids the signed-in user blocked, for hiding them from search. Empty when signed out. */
export async function getMyBlockedIds(): Promise<Set<string>> {
  const user = await getCurrentUser();
  if (!user) return new Set();
  const supabase = await createClient();
  const { data } = await supabase.from("user_blocks").select("blocked_id").eq("blocker_id", user.id);
  return new Set((data ?? []).map((b) => b.blocked_id));
}

/**
 * Contact state between the signed-in user and another person: whether the
 * viewer blocked them, and whether contact is possible at all (a block in
 * either direction stops it, without revealing who blocked whom).
 */
export async function getContactState(otherId: string): Promise<{ iBlocked: boolean; canContact: boolean; deleted: boolean }> {
  const user = await getCurrentUser();
  if (!user || user.id === otherId) return { iBlocked: false, canContact: true, deleted: false };
  const supabase = await createClient();
  const [{ count }, { data: can }, { data: profile }] = await Promise.all([
    supabase.from("user_blocks").select("blocked_id", { count: "exact", head: true }).eq("blocker_id", user.id).eq("blocked_id", otherId),
    supabase.rpc("can_contact", { p_other: otherId }),
    supabase.from("profiles").select("deleted_at").eq("id", otherId).maybeSingle(),
  ]);
  return { iBlocked: (count ?? 0) > 0, canContact: can ?? true, deleted: Boolean(profile?.deleted_at) };
}
