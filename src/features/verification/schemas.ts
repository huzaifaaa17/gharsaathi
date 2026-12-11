import { z } from "zod";
import { normalizeCnic } from "./cnic";

/** Bump when the consent wording changes; stored with each submission. */
export const CONSENT_VERSION = "2026-12-v1";

export const MAX_DOCUMENT_BYTES = 5 * 1024 * 1024;
export const ALLOWED_DOCUMENT_TYPES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export const ALLOWED_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export const DOCUMENT_KINDS = ["cnicFront", "cnicBack", "photo"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** Validates a selected file before upload. Returns an error message or null. */
export function validateDocumentFile(file: File, kind: DocumentKind): string | null {
  const allowed: readonly string[] = kind === "photo" ? ALLOWED_PHOTO_TYPES : ALLOWED_DOCUMENT_TYPES;
  if (!allowed.includes(file.type)) {
    return kind === "photo" ? "Photo must be a JPG, PNG or WebP image." : "Upload a JPG, PNG, WebP or PDF file.";
  }
  if (file.size > MAX_DOCUMENT_BYTES) return "File must be 5 MB or smaller.";
  if (file.size === 0) return "This file is empty.";
  return null;
}

export const cnicSchema = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const n = normalizeCnic(v);
    if (!n) {
      ctx.addIssue({ code: "custom", message: "Enter the 13-digit CNIC, e.g. 12345-1234567-1." });
      return z.NEVER;
    }
    return n;
  });

/** Text fields of the form (files are uploaded separately, then passed as paths). */
export const identityDetailsSchema = z.object({
  fullLegalName: z.string().trim().min(2, "Enter your full name as on your CNIC.").max(120),
  cnicNumber: cnicSchema,
  cityId: z.coerce.number().int().positive("Choose your city."),
  /** Typed by the user (no fixed list); whitespace is tidied the same way the database does. */
  areaName: z
    .string()
    .transform((s) => s.trim().replace(/\s+/g, " "))
    .pipe(z.string().min(2, "Enter your town or area.").max(80, "Town or area is too long.")),
  addressLine: z.string().trim().min(5, "Enter your house and street address.").max(300),
  landmark: z.string().trim().max(120).optional().default(""),
  consent: z.literal(true, { message: "You must give consent to continue." }),
});
export type IdentityDetailsInput = z.input<typeof identityDetailsSchema>;

const docPath = z.string().regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|pdf)$/i, "Invalid document.");

export const submitIdentitySchema = identityDetailsSchema.extend({
  cnicFrontPath: docPath,
  cnicBackPath: docPath,
  photoPath: docPath,
});
export type SubmitIdentityInput = z.input<typeof submitIdentitySchema>;

export const REVIEW_DECISIONS = ["verified", "rejected", "resubmission_required"] as const;

/** Why a submission was not accepted. About the DOCUMENTS, never the person. */
export const IDENTITY_REJECTION_REASONS = {
  document_unreadable: "Document unreadable (blurry, cropped or glare)",
  document_incomplete: "A side of the CNIC or the photo is missing",
  details_mismatch: "Name or CNIC number does not match the form",
  photo_mismatch: "Photo does not match the CNIC picture",
  document_expired: "CNIC has expired",
  not_a_cnic: "Wrong document uploaded",
  other: "Other (explain in the note)",
} as const;
export type IdentityRejectionReason = keyof typeof IDENTITY_REJECTION_REASONS;
const REASON_KEYS = Object.keys(IDENTITY_REJECTION_REASONS) as [IdentityRejectionReason, ...IdentityRejectionReason[]];

export const reviewSchema = z
  .object({
    userId: z.uuid(),
    decision: z.enum(REVIEW_DECISIONS),
    reason: z.enum(REASON_KEYS).optional(),
    note: z.string().trim().max(1000).optional().default(""),
  })
  .refine((v) => v.decision === "verified" || v.note.length >= 5, {
    message: "Give the user a reason (at least 5 characters).",
    path: ["note"],
  })
  .refine((v) => v.decision === "verified" || !!v.reason, {
    message: "Choose a rejection reason.",
    path: ["reason"],
  });
export type ReviewInput = z.input<typeof reviewSchema>;
