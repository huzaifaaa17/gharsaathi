import { siteUrl as envSiteUrl } from "@/lib/env";

/**
 * Phone (SMS) sign-in and phone verification need an SMS provider configured in
 * Supabase Auth. Off by default; set NEXT_PUBLIC_PHONE_AUTH_ENABLED=true once
 * SMS is configured. The server actions check this flag too, not just the UI.
 */
export const PHONE_AUTH_ENABLED = process.env.NEXT_PUBLIC_PHONE_AUTH_ENABLED === "true";

/**
 * Public site origin used in auth email links. Must also be listed in Supabase
 * Auth → URL Configuration → Redirect URLs. Never derived from the request Host
 * header, which a client controls.
 */
export function siteUrl(): string {
  return envSiteUrl();
}

/** Link target for email confirmation / recovery links (see src/app/auth/confirm/route.ts). */
export function authConfirmUrl(next: string): string {
  return `${siteUrl()}/auth/confirm?next=${encodeURIComponent(next)}`;
}
