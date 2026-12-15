import { z } from "zod";

/** The word a user types to confirm deleting their account. */
export const DELETE_CONFIRMATION = "DELETE";

export const deleteAccountSchema = z.object({
  confirm: z.string().trim().refine((v) => v === DELETE_CONFIRMATION, `Type ${DELETE_CONFIRMATION} in capital letters to confirm.`),
});
export type DeleteAccountInput = z.input<typeof deleteAccountSchema>;

export type StoredFile = { bucket_id: string; path: string };

/** Groups the files returned by delete_my_account per Storage bucket. */
export function groupFilesByBucket(files: readonly StoredFile[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const f of files) {
    if (!f.bucket_id || !f.path) continue;
    const list = out.get(f.bucket_id) ?? [];
    list.push(f.path);
    out.set(f.bucket_id, list);
  }
  return out;
}
