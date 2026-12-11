import "server-only";
import { getCurrentUser } from "@/lib/auth/session";
import { dashboardPathFor } from "@/lib/auth/redirects";
import { getMyOnboarding } from "@/features/onboarding/queries";
import { safeNextPath } from "./schemas";

/**
 * Where to send a user right after they sign in.
 *
 * A server action that redirects to /dashboard, which then redirects again
 * (to /onboarding or a role dashboard) from inside a Suspense boundary, can
 * leave the client stuck on "Rendering". So the default destination is
 * resolved here and the action redirects straight to the final page.
 * Roles and onboarding state come from the database, never from the client.
 */
export async function landingPath(next: string | null | undefined): Promise<string> {
  const target = safeNextPath(next);
  if (target !== "/dashboard") return target;
  try {
    if (!(await getCurrentUser())) return target;
    const { user, onboarding } = await getMyOnboarding();
    return dashboardPathFor(user.roles, onboarding.complete);
  } catch {
    // /dashboard still routes correctly, just with one extra hop.
    return target;
  }
}
