import { z } from "zod";

export const blockSchema = z.object({
  userId: z.string().uuid("Choose a person to block."),
  reason: z
    .string()
    .trim()
    .max(500, "Keep the note under 500 characters.")
    .optional()
    .transform((v) => (v ? v : undefined)),
});
export type BlockInput = z.input<typeof blockSchema>;

export const unblockSchema = z.object({ userId: z.string().uuid() });
