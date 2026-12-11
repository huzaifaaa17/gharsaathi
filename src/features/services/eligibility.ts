import type { AppRole } from "@/lib/auth/roles";

/**
 * Which service categories a provider may publish right now. Mirrors the
 * database rule private.can_offer_category (identity verified, a matching
 * provider role, and every required credential approved and in date). The
 * database stays authoritative; this only explains things in the dashboard.
 */
export function offerableCategoryIds(
  categories: readonly { id: number; allowedRoles: readonly AppRole[]; requiredCredentials: readonly string[] }[],
  input: { roles: readonly AppRole[]; identityVerified: boolean; verifiedCredentialTypes: readonly string[] },
): number[] {
  if (!input.identityVerified) return [];
  return categories
    .filter((c) => c.allowedRoles.some((r) => input.roles.includes(r)))
    .filter((c) => c.requiredCredentials.every((t) => input.verifiedCredentialTypes.includes(t)))
    .map((c) => c.id);
}

/** Categories a provider's roles allow at all (whether or not verified yet). */
export function categoriesForRoles<T extends { allowedRoles: readonly AppRole[] }>(categories: readonly T[], roles: readonly AppRole[]): T[] {
  return categories.filter((c) => c.allowedRoles.some((r) => roles.includes(r)));
}
