import { ROLE_HOME, type AppRole } from "./roles";

/**
 * Where /dashboard should send a signed-in user.
 * - Unfinished onboarding (CNIC, plus credentials for healthcare roles) comes first.
 * - One distinct dashboard → go straight there.
 * - Several (e.g. customer + nurse) → stay on /dashboard and let them choose.
 * Roles always come from the database, never from the client.
 */
export function dashboardPathFor(roles: readonly AppRole[], onboardingComplete: boolean): string {
  if (roles.length === 0) return "/account";
  if (!onboardingComplete && roles.some((r) => r !== "admin")) return "/onboarding";
  const homes = [...new Set(roles.map((r) => ROLE_HOME[r]))];
  return homes.length === 1 ? homes[0] : "/dashboard";
}
