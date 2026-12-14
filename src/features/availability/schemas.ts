import { z } from "zod";
import { addDays, isLocalDate, isLocalDateTime, isLocalTime, isoToKarachiLocal, karachiLocalToIso } from "@/lib/time";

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

/** A weekday (0 = Sunday … 6 = Saturday) to mark as a regular day off. */
export const weekdaySchema = z.coerce.number().int().min(0).max(6);

/**
 * Whole days off between two Karachi dates, both included:
 * from 00:00 on the first day until 00:00 after the last day.
 */
export const daysOffSchema = z
  .object({
    startDate: z.string().refine(isLocalDate, "Choose the first day off."),
    endDate: z.string().refine(isLocalDate, "Choose the last day off."),
    reason: z.string().trim().max(200, "At most 200 characters.").optional().default(""),
  })
  .refine((v) => v.endDate >= v.startDate, { path: ["endDate"], message: "The last day must be on or after the first day." })
  .transform((v, ctx) => {
    try {
      const startsAt = karachiLocalToIso(`${v.startDate}T00:00`);
      const endsAt = karachiLocalToIso(`${addDays(v.endDate, 1)}T00:00`);
      if (new Date(endsAt).getTime() - new Date(startsAt).getTime() > 366 * 86_400_000) {
        ctx.addIssue({ code: "custom", path: ["endDate"], message: "Time off can be at most one year." });
        return z.NEVER;
      }
      return { startsAt, endsAt, reason: v.reason };
    } catch {
      ctx.addIssue({ code: "custom", path: ["startDate"], message: "Invalid date." });
      return z.NEVER;
    }
  });
export type DaysOffInput = z.input<typeof daysOffSchema>;

/**
 * If a time-off entry covers whole Karachi days (midnight to midnight), returns
 * its first and last day ("YYYY-MM-DD", both included); otherwise null.
 */
export function wholeDaysOf(startsAt: string, endsAt: string): { first: string; last: string } | null {
  const start = isoToKarachiLocal(startsAt);
  const end = isoToKarachiLocal(endsAt);
  if (!start.endsWith("T00:00") || !end.endsWith("T00:00")) return null;
  return { first: start.slice(0, 10), last: addDays(end.slice(0, 10), -1) };
}

/** Overlap check for weekly windows on the same day ("HH:MM" strings compare correctly). */
export function overlapsExisting(
  slots: readonly { weekday: number; startTime: string; endTime: string }[],
  weekday: number,
  start: string,
  end: string,
): boolean {
  return slots.some((s) => s.weekday === weekday && start < s.endTime.slice(0, 5) && s.startTime.slice(0, 5) < end);
}
