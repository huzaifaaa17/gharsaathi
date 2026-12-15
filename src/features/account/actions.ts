"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import { dbFailure, invalid, type ActionResult } from "@/lib/action-result";
import { deleteAccountSchema, groupFilesByBucket, type DeleteAccountInput } from "./schemas";

/**
 * Deletes the signed-in user's account. The database function erases personal
 * data, closes the login and keeps shared history (bookings, chats, reviews,
 * reports) for the other people; it refuses admins and unfinished work. Files
 * cannot be removed from SQL, so they are removed here through Storage, still
 * with the user's own session (Storage policies allow it once the records that
 * referenced them are gone). Finally the browser session is cleared.
 */
export async function deleteAccountAction(input: DeleteAccountInput): Promise<ActionResult> {
  await requireUser();
  const parsed = deleteAccountSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);

  const supabase = await createClient();
  const { data: files, error } = await supabase.rpc("delete_my_account", { p_confirm: parsed.data.confirm });
  if (error) return dbFailure(error);

  // Best effort: the account is already deleted; a file that could not be
  // removed stays in a private bucket that only admins can read.
  for (const [bucket, paths] of groupFilesByBucket(files ?? [])) {
    const { error: removeError } = await supabase.storage.from(bucket).remove(paths);
    if (removeError) console.error("Account deletion: could not remove files", bucket, paths.length);
  }

  await supabase.auth.signOut({ scope: "local" });
  revalidatePath("/", "layout");
  redirect("/login?notice=account-deleted");
}
