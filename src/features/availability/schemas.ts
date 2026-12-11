import { z } from "zod";
import { isLocalDateTime, isLocalTime, karachiLocalToIso } from "@/lib/time";

const time = z.string().refine(isLocalTime, "Choose a time.").transform((t) => t.slice(0, 5));

/** One weekly working window, e.g. Monday 09:00–17:00 (Pakistan time). */
export const availabilitySlotSchema = z
  .object({
    weekdays: z.array(z.coerce.number().int().min(0).max(6)).min(1, "Choose at least one day."),
    startTime: time,
    endTime: time,
  })
  .refine((v) => v.endTime > v.startTime, { path: ["endTime"], message: "The end time must be after the start time." });
export type AvailabilitySlotInput = z.input<typeof availabilitySlotSchema>;

/** Leave / time off between two Karachi date-times. */
export const timeOffSchema = z
  .object({
    startsAt: z.string().refine(isLocalDateTime, "Choose the start date and time."),
    endsAt: z.string().refine(isLocalDateTime, "Choose the end date and time."),
    reason: z.string().trim().max(200, "At most 200 characters.").optional().default(""),
  })
  .refine((v) => v.endsAt > v.startsAt, { path: ["endsAt"], message: "The end must be after the start." })
  .transform((v, ctx) => {
    try {
      const startsAt = karachiLocalToIso(v.startsAt);
      const endsAt = karachiLocalToIso(v.endsAt);
      if (new Date(endsAt).getTime() - new Date(startsAt).getTime() > 366 * 86_400_000) {
        ctx.addIssue({ code: "custom", path: ["endsAt"], message: "Time off can be at most one year." });
        return z.NEVER;
      }
      return { startsAt, endsAt, reason: v.reason };
    } catch {
      ctx.addIssue({ code: "custom", path: ["startsAt"], message: "Invalid date." });
      return z.NEVER;
    }
  });
export type TimeOffInput = z.input<typeof timeOffSchema>;

/** Overlap check for weekly windows on the same day ("HH:MM" strings compare correctly). */
export function overlapsExisting(
  slots: readonly { weekday: number; startTime: string; endTime: string }[],
  weekday: number,
  start: string,
  end: string,
): boolean {
  return slots.some((s) => s.weekday === weekday && start < s.endTime.slice(0, 5) && s.startTime.slice(0, 5) < end);
}
