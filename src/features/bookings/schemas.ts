import { z } from "zod";
import { isLocalDate, isLocalDateTime, isLocalTime, karachiLocalToIso } from "@/lib/time";

const uuid = z.string().uuid("Invalid reference.");
const note = (max = 500) => z.string().trim().max(max, `At most ${max} characters.`).optional().default("");
const localDateTime = (msg: string) =>
  z
    .string()
    .refine(isLocalDateTime, msg)
    .transform((v, ctx) => {
      try {
        return karachiLocalToIso(v);
      } catch {
        ctx.addIssue({ code: "custom", message: "Invalid date." });
        return z.NEVER;
      }
    });
const optionalTime = z
  .string()
  .refine((v) => v === "" || isLocalTime(v), "Choose a time.")
  .transform((v) => (v === "" ? null : v.slice(0, 5)));

/** Hourly / daily / single session / fixed visit. Quantity = hours, days or sessions. */
export const oneTimeRequestSchema = z.object({
  serviceId: uuid,
  startsAt: localDateTime("Choose a date and start time."),
  quantity: z.coerce.number({ message: "Enter how long." }).positive("Enter how long.").max(744, "That is too long for one booking."),
  addressId: uuid,
  note: note(),
});
export type OneTimeRequestInput = z.input<typeof oneTimeRequestSchema>;

/** A package: every session time is chosen up front. */
export const packageRequestSchema = z.object({
  serviceId: uuid,
  sessionStarts: z
    .array(localDateTime("Choose a date and time for every session."))
    .min(2, "A package has at least 2 sessions.")
    .max(50)
    .refine((list) => new Set(list).size === list.length, "Two sessions have the same time."),
  addressId: uuid,
  note: note(),
});
export type PackageRequestInput = z.input<typeof packageRequestSchema>;

/** Part-time, permanent or live-in employment request (monthly salary from the service). */
export const employmentRequestSchema = z
  .object({
    serviceId: uuid,
    liveIn: z.boolean(),
    startDate: z.string().refine(isLocalDate, "Choose a start date."),
    endDate: z.string().refine((v) => v === "" || isLocalDate(v), "Choose an end date.").transform((v) => v || null),
    workingDays: z.array(z.coerce.number().int().min(0).max(6)).min(1, "Choose the working days."),
    weeklyHoliday: z
      .string()
      .transform((v) => (v === "" ? null : Number(v)))
      .pipe(z.number().int().min(0).max(6).nullable()),
    dailyStartTime: optionalTime,
    dailyEndTime: optionalTime,
    accommodation: z.boolean(),
    roomDetails: note(300),
    meals: z.boolean(),
    foodDetails: note(300),
    duties: z.string().trim().min(5, "Describe the duties.").max(2000),
    trialPeriodDays: z.coerce.number().int().min(0).max(90),
    noticePeriodDays: z.coerce.number().int().min(0).max(90),
    annualLeaveDays: z.coerce.number().int().min(0).max(60),
    addressId: uuid,
    note: note(),
  })
  .superRefine((v, ctx) => {
    if (v.endDate && v.endDate < v.startDate) ctx.addIssue({ code: "custom", path: ["endDate"], message: "The end date must be after the start." });
    if (v.weeklyHoliday !== null && v.workingDays.includes(v.weeklyHoliday)) {
      ctx.addIssue({ code: "custom", path: ["weeklyHoliday"], message: "The weekly holiday cannot also be a working day." });
    }
    if (v.liveIn) {
      if (!v.accommodation) ctx.addIssue({ code: "custom", path: ["accommodation"], message: "Live-in work requires accommodation." });
    } else if (!v.dailyStartTime || !v.dailyEndTime) {
      ctx.addIssue({ code: "custom", path: ["dailyStartTime"], message: "Enter the daily working hours." });
    }
    if (v.dailyStartTime && v.dailyEndTime && v.dailyEndTime <= v.dailyStartTime) {
      ctx.addIssue({ code: "custom", path: ["dailyEndTime"], message: "The end time must be after the start time." });
    }
  });
export type EmploymentRequestInput = z.input<typeof employmentRequestSchema>;

export const respondSchema = z.object({ bookingId: uuid, accept: z.boolean(), note: note() });

export const cancelSchema = z.object({ bookingId: uuid, reason: note() });
export type CancelInput = z.input<typeof cancelSchema>;

export const rescheduleSchema = z.object({ bookingId: uuid, startsAt: localDateTime("Choose the new date and time."), note: note() });
export type RescheduleInput = z.input<typeof rescheduleSchema>;

export const followUpSchema = z.object({ bookingId: uuid, startsAt: localDateTime("Choose a date and time."), note: note() });
export type FollowUpInput = z.input<typeof followUpSchema>;

export const noticeSchema = z.object({
  bookingId: uuid,
  lastDay: z.string().refine(isLocalDate, "Choose the last working day."),
  reason: z.string().trim().min(5, "Please give a reason.").max(1000),
});
export type NoticeInput = z.input<typeof noticeSchema>;

export const paymentSchema = z
  .object({ bookingId: uuid, status: z.enum(["paid", "disputed"]), reason: note(1000) })
  .refine((v) => v.status !== "disputed" || v.reason.length >= 5, { path: ["reason"], message: "Describe the payment problem." });
export type PaymentInput = z.input<typeof paymentSchema>;

export const reviewSchema = z.object({
  bookingId: uuid,
  rating: z.coerce.number().int().min(1, "Choose 1 to 5 stars.").max(5),
  comment: note(1000),
});
export type ReviewInput = z.input<typeof reviewSchema>;
