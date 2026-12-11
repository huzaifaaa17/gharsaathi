import { z } from "zod";
import { POLICE_REJECTION_REASONS } from "./status";

/** Today's date in Pakistan as YYYY-MM-DD (dates on certificates are Pakistani calendar dates). */
export function karachiToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(now);
}

const text = (min: number, max: number, message: string) =>
  z.string().trim().min(min, message).max(max, `Use at most ${max} characters.`);

const isoDate = (message: string) => z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, message);

const optionalIsoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date picker.")
  .optional()
  .or(z.literal(""))
  .transform((v) => (v ? v : undefined));

const authority = text(2, 150, "Enter the police office that issued it, e.g. Police Khidmat Markaz Lahore.");
const district = text(2, 80, "Enter the district.");

// ---- Provider: "I have applied to the police" -------------------------------------
export const policeApplicationSchema = z
  .object({
    authority,
    district,
    applicationReference: text(3, 60, "Enter the application or tracking number."),
    appliedOn: isoDate("Enter the date you applied."),
  })
  .superRefine((d, ctx) => {
    if (d.appliedOn > karachiToday()) {
      ctx.addIssue({ code: "custom", path: ["appliedOn"], message: "The application date cannot be in the future." });
    }
  });
export type PoliceApplicationInput = z.input<typeof policeApplicationSchema>;

// ---- Provider: upload the certificate ------------------------------------------------
const evidenceFields = {
  authority,
  district,
  referenceNumber: text(3, 60, "Enter the certificate or reference number."),
  verifiedOn: isoDate("Enter the date on the certificate."),
  expiresOn: optionalIsoDate,
};

type EvidenceDates = { verifiedOn: string; expiresOn?: string };
const checkEvidenceDates = (d: EvidenceDates, ctx: z.RefinementCtx) => {
  const today = karachiToday();
  if (d.verifiedOn > today) {
    ctx.addIssue({ code: "custom", path: ["verifiedOn"], message: "The certificate date cannot be in the future." });
  }
  if (d.expiresOn && d.expiresOn <= d.verifiedOn) {
    ctx.addIssue({ code: "custom", path: ["expiresOn"], message: "The expiry date must be after the certificate date." });
  } else if (d.expiresOn && d.expiresOn < today) {
    ctx.addIssue({ code: "custom", path: ["expiresOn"], message: "This certificate has already expired." });
  }
};

export const policeEvidenceDetailsSchema = z.object(evidenceFields).superRefine(checkEvidenceDates);
export type PoliceEvidenceDetailsInput = z.input<typeof policeEvidenceDetailsSchema>;

export const submitPoliceEvidenceSchema = z
  .object({
    ...evidenceFields,
    documentPath: z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|pdf)$/i, "Upload the certificate."),
  })
  .superRefine(checkEvidenceDates);
export type SubmitPoliceEvidenceInput = z.input<typeof submitPoliceEvidenceSchema>;

// ---- Admin ----------------------------------------------------------------------------
const providerId = z.string().regex(/^[0-9a-f-]{36}$/i, "Invalid provider.");

export const adminPoliceReviewSchema = z
  .object({
    providerId,
    decision: z.enum(["completed", "rejected"]),
    confirmationMethod: z.string().trim().max(500).optional().default(""),
    rejectionReason: z.enum(POLICE_REJECTION_REASONS).optional(),
    note: z.string().trim().max(1000).optional().default(""),
    expiresOn: optionalIsoDate,
  })
  .superRefine((d, ctx) => {
    if (d.decision === "completed" && d.confirmationMethod.length < 10) {
      ctx.addIssue({
        code: "custom",
        path: ["confirmationMethod"],
        message: "Describe how you confirmed the certificate with the issuing authority (at least 10 characters).",
      });
    }
    if (d.decision === "completed" && d.expiresOn && d.expiresOn < karachiToday()) {
      ctx.addIssue({ code: "custom", path: ["expiresOn"], message: "The expiry date is in the past." });
    }
    if (d.decision === "rejected" && !d.rejectionReason) {
      ctx.addIssue({ code: "custom", path: ["rejectionReason"], message: "Choose a reason." });
    }
    if (d.decision === "rejected" && d.rejectionReason === "other" && d.note.length < 5) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "Explain the reason (at least 5 characters)." });
    }
  });
export type AdminPoliceReviewInput = z.input<typeof adminPoliceReviewSchema>;

export const adminPoliceRequestSchema = z.object({
  providerId,
  note: z.string().trim().max(500).optional().default(""),
});
export type AdminPoliceRequestInput = z.input<typeof adminPoliceRequestSchema>;
