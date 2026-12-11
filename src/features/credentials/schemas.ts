import { z } from "zod";
import { normalizePakistaniMobile } from "@/features/auth/phone";
import { Constants, type Enums } from "@/types/database";
import type { CredentialType } from "@/features/onboarding/status";

export const CREDENTIAL_TYPES = Constants.public.Enums.credential_type;
export const QUALIFICATION_LEVELS = Constants.public.Enums.qualification_level;
export type QualificationLevel = Enums<"qualification_level">;

export const CREDENTIAL_LABELS: Record<CredentialType, string> = {
  nursing_registration: "Nursing council registration",
  nursing_degree: "Nursing degree or diploma",
  physiotherapy_degree: "Physiotherapy qualification (e.g. DPT)",
  physiotherapy_registration: "Physiotherapy registration (where applicable)",
  experience_reference: "Work reference (previous employer)",
  other_certificate: "Other training certificate",
};

export const QUALIFICATION_LEVEL_LABELS: Record<QualificationLevel, string> = {
  certificate: "Certificate",
  diploma: "Diploma",
  bachelors: "Bachelor's degree",
  post_rn_bachelors: "Post-RN bachelor's degree",
  masters: "Master's degree",
  doctorate: "Doctorate (e.g. DPT)",
  other: "Other",
};

/** Formal registrations need a number and a council (DB check constraint). */
export const NEEDS_REGISTRATION: readonly CredentialType[] = ["nursing_registration", "physiotherapy_registration"];
/** Qualifications need an institution, level and completion date (DB function). */
export const DEGREE_TYPES: readonly CredentialType[] = ["nursing_degree", "physiotherapy_degree"];
export const isDegree = (type: CredentialType) => DEGREE_TYPES.includes(type);
export const isRegistration = (type: CredentialType) => NEEDS_REGISTRATION.includes(type);
/** Everything except a work reference needs an uploaded document (DB check constraint). */
export const needsDocument = (type: CredentialType) => type !== "experience_reference";
export const MAX_SUPPORTING_DOCUMENTS = 4;
export const MAX_SPECIALTIES = 10;

/** The healthcare role a credential type belongs to (mirrors private.credential_role). */
export function credentialRole(type: CredentialType): "nurse" | "physiotherapist" | null {
  if (type === "nursing_degree" || type === "nursing_registration") return "nurse";
  if (type === "physiotherapy_degree" || type === "physiotherapy_registration") return "physiotherapist";
  return null;
}

/** Registration numbers are taken exactly as printed: letters, digits, spaces, / . - */
export const REGISTRATION_NUMBER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 /.-]*$/;

const karachiToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date picker.")
  .optional()
  .or(z.literal(""))
  .transform((v) => (v ? v : undefined));

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use at most ${max} characters.`)
    .optional()
    .transform((v) => (v ? v.replace(/\s+/g, " ") : undefined));

const optionalYears = z.preprocess(
  (v) => (v === "" || v === null || v === undefined ? undefined : v),
  z.coerce.number({ message: "Enter a number of years." }).int("Whole years only.").min(0).max(60, "At most 60 years.").optional(),
);

export const credentialDetailsSchema = z
  .object({
    credentialType: z.enum(CREDENTIAL_TYPES, { message: "Choose a credential type." }),
    title: z.string().trim().min(2, "Enter the qualification name, e.g. “BSc Nursing”.").max(150),
    institution: optionalText(150),
    qualificationLevel: z.enum(QUALIFICATION_LEVELS).optional().or(z.literal("")).transform((v) => (v ? v : undefined)),
    issuingBody: optionalText(150),
    registrationNumber: optionalText(60),
    issuedOn: isoDate,
    expiresOn: isoDate,
    specialties: z.array(z.string().regex(/^[a-z0-9-]+$/)).max(MAX_SPECIALTIES, `Choose at most ${MAX_SPECIALTIES}.`).default([]),
    referenceName: optionalText(100),
    referencePhone: z
      .string()
      .trim()
      .optional()
      .transform((v, ctx) => {
        if (!v) return undefined;
        const n = normalizePakistaniMobile(v);
        if (!n) {
          ctx.addIssue({ code: "custom", message: "Enter a Pakistani mobile number." });
          return z.NEVER;
        }
        return n;
      }),
    referenceRelationship: optionalText(100),
    experienceYears: optionalYears,
  })
  .superRefine((d, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (isDegree(d.credentialType)) {
      if (!d.institution || d.institution.length < 2) issue("institution", "Enter the institution that awarded it.");
      if (!d.qualificationLevel) issue("qualificationLevel", "Choose the qualification level.");
      if (!d.issuedOn) issue("issuedOn", "Enter the completion date.");
    }
    if (isRegistration(d.credentialType)) {
      if (!d.registrationNumber || d.registrationNumber.length < 3 || !REGISTRATION_NUMBER_PATTERN.test(d.registrationNumber)) {
        issue("registrationNumber", "Enter the registration number exactly as it appears on your certificate.");
      }
      if (!d.issuingBody) issue("issuingBody", "Enter the registering council, e.g. PNMC.");
    }
    if (d.credentialType === "experience_reference") {
      if (!d.referenceName) issue("referenceName", "Enter the reference’s name.");
      if (!d.referencePhone) issue("referencePhone", "Enter the reference’s mobile number.");
    }
    if (d.specialties.length && !isDegree(d.credentialType)) issue("specialties", "Specialties go with a qualification.");
    if (new Set(d.specialties).size !== d.specialties.length) issue("specialties", "Each specialty only once.");

    const today = karachiToday();
    if (d.issuedOn && d.issuedOn > today) issue("issuedOn", "This date cannot be in the future.");
    if (d.issuedOn && d.expiresOn && d.expiresOn <= d.issuedOn) issue("expiresOn", "Expiry must be after the issue date.");
    else if (d.expiresOn && d.expiresOn < today) issue("expiresOn", "This credential has already expired.");
  });
export type CredentialDetailsInput = z.input<typeof credentialDetailsSchema>;

const documentPath = z
  .string()
  .regex(/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp|pdf)$/i, "Invalid document.");

export const submitCredentialSchema = credentialDetailsSchema
  .and(
    z.object({
      documentPath: documentPath.optional(),
      supportingDocumentPaths: z.array(documentPath).max(MAX_SUPPORTING_DOCUMENTS, `Attach at most ${MAX_SUPPORTING_DOCUMENTS} extra documents.`).default([]),
      credentialId: z.string().regex(/^[0-9a-f-]{36}$/i).optional(),
    }),
  )
  .superRefine((d, ctx) => {
    if (needsDocument(d.credentialType) && !d.documentPath) {
      ctx.addIssue({ code: "custom", path: ["documentPath"], message: "Upload the certificate." });
    }
    const all = [d.documentPath, ...d.supportingDocumentPaths].filter(Boolean);
    if (new Set(all).size !== all.length) {
      ctx.addIssue({ code: "custom", path: ["supportingDocumentPaths"], message: "Each document must be a different file." });
    }
  });
export type SubmitCredentialInput = z.input<typeof submitCredentialSchema>;

// ---- Admin review -----------------------------------------------------------------------
export const CREDENTIAL_DECISIONS = ["verified", "rejected", "resubmission_required"] as const;

export const adminCredentialReviewSchema = z
  .object({
    credentialId: z.string().regex(/^[0-9a-f-]{36}$/i, "Invalid credential."),
    credentialType: z.enum(CREDENTIAL_TYPES),
    decision: z.enum(CREDENTIAL_DECISIONS),
    note: z.string().trim().max(1000).optional().default(""),
    verificationMethod: z.string().trim().max(500).optional().default(""),
  })
  .superRefine((d, ctx) => {
    if (d.decision !== "verified" && d.note.length < 5) {
      ctx.addIssue({ code: "custom", path: ["note"], message: "Tell the provider why (at least 5 characters)." });
    }
    if (d.decision === "verified" && isRegistration(d.credentialType) && d.verificationMethod.length < 10) {
      ctx.addIssue({
        code: "custom",
        path: ["verificationMethod"],
        message: "Record how you checked the registration with the council (at least 10 characters).",
      });
    }
  });
export type AdminCredentialReviewInput = z.input<typeof adminCredentialReviewSchema>;
