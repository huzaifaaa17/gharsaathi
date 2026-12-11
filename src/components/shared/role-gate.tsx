import type { ReactNode } from "react";
import { requireRole } from "@/lib/auth/session";
import { requireOnboarded } from "@/features/onboarding/queries";
import type { AppRole } from "@/lib/auth/roles";

/**
 * Server-side authorisation for a section. Render inside <Suspense>: it reads
 * the session at request time. Redirects to /login, /dashboard (wrong role) or
 * /onboarding (identity / credentials not yet submitted) on failure.
 */
export async function RoleGate({
  allowed,
  requireOnboarding = true,
  children,
}: {
  allowed: readonly AppRole[];
  requireOnboarding?: boolean;
  children: ReactNode;
}) {
  await requireRole(allowed);
  if (requireOnboarding) await requireOnboarded();
  return <>{children}</>;
}
