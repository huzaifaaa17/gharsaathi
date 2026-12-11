import type { AppRole } from "@/lib/auth/roles";
import type { VerificationStatus } from "@/features/verification/status";
import type { Enums } from "@/types/database";
import { policeView, type PoliceRecordSummary } from "@/features/police/status";

export type CredentialType = Enums<"credential_type">;

/**
 * Credentials a healthcare role must have verified, ALL of them. Mirrors
 * service_categories.required_credentials in the database (nursing needs the
 * qualification AND the council registration; physiotherapy needs the
 * qualification, registration only where applicable). The database remains
 * the authority when a service is published or booked.
 */
export const REQUIRED_CREDENTIALS: Partial<Record<AppRole, readonly CredentialType[]>> = {
  nurse: ["nursing_degree", "nursing_registration"],
  physiotherapist: ["physiotherapy_degree"],
};

/** Credential types each role may submit at all (matches private.credential_allowed_for). */
export const SUBMITTABLE_CREDENTIALS: Record<"house_helper" | "nurse" | "physiotherapist", readonly CredentialType[]> = {
  house_helper: ["experience_reference", "other_certificate"],
  nurse: ["nursing_registration", "nursing_degree", "experience_reference", "other_certificate"],
  physiotherapist: ["physiotherapy_degree", "physiotherapy_registration", "experience_reference", "other_certificate"],
};

export type StepState = "todo" | "action_needed" | "in_review" | "done";
export type OnboardingStep = {
  key: "identity" | "credentials:nurse" | "credentials:physiotherapist" | "police";
  state: StepState;
  href: string;
  /** Optional steps are shown but never block the dashboards. */
  optional?: boolean;
};
export type Onboarding = { steps: OnboardingStep[]; complete: boolean; nextHref: string | null };

export type CredentialSummary = { type: CredentialType; status: VerificationStatus; expiresOn: string | null };

/** A submitted step is enough to use the dashboards; the database enforces "verified" for bookings and listings. */
const SATISFIED: readonly StepState[] = ["in_review", "done"];

export function identityStepState(status: VerificationStatus): StepState {
  switch (status) {
    case "verified":
      return "done";
    case "pending":
      return "in_review";
    case "rejected":
    case "resubmission_required":
      return "action_needed";
    default:
      return "todo";
  }
}

/** State of ONE required credential type. */
export function singleCredentialState(
  type: CredentialType,
  credentials: readonly CredentialSummary[],
  today: string,
): StepState {
  const relevant = credentials.filter((c) => c.type === type);
  const isCurrent = (c: CredentialSummary) => c.expiresOn === null || c.expiresOn >= today;
  if (relevant.some((c) => c.status === "verified" && isCurrent(c))) return "done";
  if (relevant.some((c) => c.status === "pending")) return "in_review";
  if (relevant.length > 0) return "action_needed"; // rejected, needs resubmission, or expired
  return "todo";
}

/** Every required type must be verified; the step is as far along as its weakest part. */
export function credentialStepState(
  required: readonly CredentialType[],
  credentials: readonly CredentialSummary[],
  today: string,
): StepState {
  const states = required.map((t) => singleCredentialState(t, credentials, today));
  if (states.every((s) => s === "done")) return "done";
  if (states.includes("action_needed")) return "action_needed";
  if (states.includes("todo")) return "todo";
  return "in_review";
}

/** Police verification step state. "done" only for a completed, unexpired record. */
export function policeStepState(record: PoliceRecordSummary | null, today: string): StepState {
  switch (policeView(record, today)) {
    case "completed":
      return "done";
    case "pending":
    case "submitted":
      return "in_review";
    case "requested":
    case "rejected":
    case "expired":
      return "action_needed";
    default:
      return "todo";
  }
}

/**
 * Onboarding for the roles a user holds (from the database, never the client).
 * Admin-only accounts have no onboarding.
 */
export function computeOnboarding(input: {
  roles: readonly AppRole[];
  identityStatus: VerificationStatus;
  credentials: readonly CredentialSummary[];
  police?: PoliceRecordSummary | null;
  today: string; // YYYY-MM-DD in Asia/Karachi
}): Onboarding {
  const steps: OnboardingStep[] = [];
  const needsIdentity = input.roles.some((r) => r !== "admin");
  if (needsIdentity) {
    steps.push({ key: "identity", state: identityStepState(input.identityStatus), href: "/account/verification" });
  }
  for (const role of ["nurse", "physiotherapist"] as const) {
    const required = REQUIRED_CREDENTIALS[role];
    if (required && input.roles.includes(role)) {
      steps.push({
        key: `credentials:${role}`,
        state: credentialStepState(required, input.credentials, input.today),
        href: "/account/credentials",
      });
    }
  }
  // Police verification is recommended for house helpers; other providers see it once started or requested.
  const police = input.police ?? null;
  const isProvider = input.roles.some((r) => r === "house_helper" || r === "nurse" || r === "physiotherapist");
  if (isProvider && (input.roles.includes("house_helper") || police)) {
    steps.push({ key: "police", state: policeStepState(police, input.today), href: "/account/police", optional: true });
  }
  const pendingStep = steps.find((s) => !s.optional && !SATISFIED.includes(s.state));
  return { steps, complete: !pendingStep, nextHref: pendingStep?.href ?? null };
}
