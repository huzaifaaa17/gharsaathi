import { z } from "zod";
import type { Enums } from "@/types/database";
import { isLocalDate, isLocalTime } from "@/lib/time";

export type JobPostStatus = Enums<"job_post_status">;
export type JobApplicationStatus = Enums<"job_application_status">;
export const JOB_ENGAGEMENTS = ["part_time", "permanent", "live_in"] as const;

export const JOB_STATUS_LABELS: Record<JobPostStatus, string> = { open: "Open", filled: "Filled", closed: "Closed" };

export const APPLICATION_STATUS_LABELS: Record<JobApplicationStatus, string> = {
  applied: "Applied",
  shortlisted: "Shortlisted",
  offered: "Offer sent",
  hired: "Hired",
  declined: "Offer declined",
  not_selected: "Not selected",
  withdrawn: "Withdrawn",
};

const tidy = (s: string) => s.trim().replace(/\s+/g, " ");
const optionalTime = z
  .string()
  .refine((v) => v === "" || isLocalTime(v), "Choose a time.")
  .transform((v) => (v === "" ? null : v.slice(0, 5)));

export const jobPostSchema = z
  .object({
    id: z.string().uuid().optional(),
    title: z.string().transform(tidy).pipe(z.string().min(5, "Give the job a title (at least 5 characters).").max(100)),
    categoryIds: z.array(z.coerce.number().int().positive()).min(1, "Choose at least one service.").max(6),
    engagementType: z.enum(JOB_ENGAGEMENTS),
    monthlySalary: z.coerce.number({ message: "Enter the monthly salary." }).int().min(1000, "At least Rs 1,000.").max(1_000_000),
    cityId: z.coerce.number().int().positive("Choose a city."),
    areaName: z.string().transform(tidy).pipe(z.string().min(2, "Enter the town or area.").max(80)),
    workingDays: z.array(z.coerce.number().int().min(0).max(6)).min(1, "Choose the working days."),
    weeklyHoliday: z
      .string()
      .transform((v) => (v === "" ? null : Number(v)))
      .pipe(z.number().int().min(0).max(6).nullable()),
    dailyStartTime: optionalTime,
    dailyEndTime: optionalTime,
    accommodation: z.boolean(),
    roomDetails: z.string().trim().max(300).optional().default(""),
    meals: z.boolean(),
    foodDetails: z.string().trim().max(300).optional().default(""),
    startDate: z.string().refine(isLocalDate, "Choose a start date."),
    durationMonths: z
      .string()
      .transform((v) => (v === "" ? null : Number(v)))
      .pipe(z.number().int().min(1).max(60).nullable()),
    responsibilities: z.string().trim().min(20, "Describe the responsibilities (at least 20 characters).").max(2000),
  })
  .superRefine((v, ctx) => {
    if (v.weeklyHoliday !== null && v.workingDays.includes(v.weeklyHoliday)) {
      ctx.addIssue({ code: "custom", path: ["weeklyHoliday"], message: "The weekly holiday cannot also be a working day." });
    }
    if (v.engagementType === "live_in" && !v.accommodation) {
      ctx.addIssue({ code: "custom", path: ["accommodation"], message: "Live-in jobs must provide accommodation." });
    }
    if (v.engagementType !== "live_in" && (!v.dailyStartTime || !v.dailyEndTime)) {
      ctx.addIssue({ code: "custom", path: ["dailyStartTime"], message: "Enter the daily working hours." });
    }
    if (v.dailyStartTime && v.dailyEndTime && v.dailyEndTime <= v.dailyStartTime) {
      ctx.addIssue({ code: "custom", path: ["dailyEndTime"], message: "The end time must be after the start time." });
    }
  });
export type JobPostInput = z.input<typeof jobPostSchema>;

export const applySchema = z.object({
  jobId: z.string().uuid(),
  coverNote: z.string().trim().max(1000).optional().default(""),
  expectedSalary: z
    .string()
    .transform((v) => (v.trim() === "" ? null : Number(v)))
    .pipe(z.number().int().min(1000).max(1_000_000).nullable()),
});
export type ApplyInput = z.input<typeof applySchema>;

export const offerSchema = z.object({
  applicationId: z.string().uuid(),
  addressId: z.string().uuid("Choose the work address."),
  monthlySalary: z
    .string()
    .transform((v) => (v.trim() === "" ? null : Number(v)))
    .pipe(z.number().int().min(1000).max(1_000_000).nullable()),
  startDate: z.string().refine((v) => v === "" || isLocalDate(v), "Choose a date.").transform((v) => v || null),
  note: z.string().trim().max(1000).optional().default(""),
});
export type OfferInput = z.input<typeof offerSchema>;
