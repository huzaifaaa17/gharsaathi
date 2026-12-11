import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { requireUser, type CurrentUser } from "@/lib/auth/session";
import type { VerificationStatus } from "@/features/verification/status";
import { computeOnboarding, type CredentialSummary, type Onboarding } from "./status";

/** Today's date in Pakistan (credential expiry is a calendar date there). */
export function todayInKarachi(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(now);
}

/** The signed-in user's onboarding state. Reads only their own rows (RLS). */
export const getMyOnboarding = cache(async (): Promise<{ user: CurrentUser; onboarding: Onboarding }> => {
  const user = await requireUser();
  const supabase = await createClient();
  const [{ data: identity }, { data: credentials }, { data: police }] = await Promise.all([
    supabase.from("identity_verifications").select("status").eq("user_id", user.id).maybeSingle(),
    supabase.from("professional_credentials").select("credential_type, status, expires_on").eq("provider_id", user.id),
    supabase.from("police_verifications").select("status, expires_on").eq("provider_id", user.id).maybeSingle(),
  ]);

  const onboarding = computeOnboarding({
    roles: user.roles,
    identityStatus: (identity?.status ?? "not_submitted") as VerificationStatus,
    credentials: (credentials ?? []).map<CredentialSummary>((c) => ({
      type: c.credential_type,
      status: c.status as VerificationStatus,
      expiresOn: c.expires_on,
    })),
    police: police ? { status: police.status, expiresOn: police.expires_on } : null,
    today: todayInKarachi(),
  });
  return { user, onboarding };
});

/** Guard for customer and provider areas: onboarding must be submitted first. */
export async function requireOnboarded(): Promise<CurrentUser> {
  const { user, onboarding } = await getMyOnboarding();
  if (!onboarding.complete) redirect("/onboarding");
  return user;
}
