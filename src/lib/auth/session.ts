import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { io } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import type { AppRole } from "@/lib/auth/roles";

export type CurrentUser = {
  id: string;
  email: string | null;
  displayName: string;
  roles: AppRole[];
};

/**
 * Data Access Layer: the single place that resolves the signed-in user.
 * Uses getClaims(), which verifies the JWT (never trust getSession() on the server).
 * Deduplicated per request with React cache().
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // getClaims() checks the token expiry with the current time, and callers go on to
  // read today's date. Mark this as request-time work so prerendering never
  // captures a timestamp into the static shell (Cache Components).
  await io();
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (error || !userId) return null;

  const [{ data: profile }, { data: roles }] = await Promise.all([
    supabase.from("profiles").select("display_name").eq("id", userId).maybeSingle(),
    supabase.from("user_roles").select("role").eq("user_id", userId),
  ]);

  return {
    id: userId,
    email: (data.claims.email as string | undefined) ?? null,
    displayName: profile?.display_name ?? "User",
    roles: (roles ?? []).map((r) => r.role as AppRole),
  };
});

export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

/** Requires at least one of the given roles; otherwise sends the user to their dashboard. */
export async function requireRole(allowed: readonly AppRole[]): Promise<CurrentUser> {
  const user = await requireUser();
  if (!user.roles.some((r) => allowed.includes(r))) redirect("/dashboard?error=forbidden");
  return user;
}

/**
 * Requires a verified CNIC identity. Use in booking flows and provider service
 * activation. The database enforces the same rule; this gives a clear redirect.
 */
export async function requireVerified(): Promise<CurrentUser> {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from("identity_verifications")
    .select("status")
    .eq("user_id", user.id)
    .maybeSingle();
  if (data?.status !== "verified") redirect("/account/verification?required=1");
  return user;
}
