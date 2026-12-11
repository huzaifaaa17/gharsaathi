import { z } from "zod";
import { Constants, type Enums } from "@/types/database";

export type ReportReason = Enums<"report_reason">;
export type ReportStatus = Enums<"report_status">;
export const REPORT_REASONS = Constants.public.Enums.report_reason;

export const REPORT_REASON_LABELS: Record<ReportReason, string> = {
  safety: "Safety concern",
  harassment: "Harassment or abuse",
  fraud: "Fraud or scam",
  no_show: "Did not show up",
  poor_service: "Poor service",
  inappropriate_content: "Inappropriate content",
  fake_profile: "Fake profile",
  payment: "Payment problem",
  employment_terms: "Employment terms not honoured",
  other: "Something else",
};

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  open: "Received",
  in_review: "Being reviewed",
  resolved: "Resolved",
  dismissed: "Closed without action",
};

export const reportSchema = z
  .object({
    bookingId: z.string().uuid().optional(),
    reportedUserId: z.string().uuid().optional(),
    reviewId: z.string().uuid().optional(),
    messageId: z.number().int().positive().optional(),
    reason: z.enum(REPORT_REASONS, { message: "Choose what happened." }),
    details: z.string().trim().min(10, "Describe what happened (at least 10 characters).").max(2000),
  })
  .refine((v) => v.bookingId || v.reportedUserId || v.reviewId || v.messageId, { path: ["details"], message: "Nothing to report." });
export type ReportInput = z.input<typeof reportSchema>;
