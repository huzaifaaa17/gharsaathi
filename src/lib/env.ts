/**
 * Public configuration, validated once with clear errors. NEXT_PUBLIC_* values
 * are inlined at build time, so each is read with a literal `process.env.X`.
 * The service-role key is NOT here: it is read only in lib/supabase/admin.ts
 * (server-only).
 */

export class EnvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EnvError";
  }
}

export function requireUrl(name: string, value: string | undefined): string {
  if (!value || !value.trim()) throw new EnvError(`${name} is not set. Copy .env.example to .env.local and fill it in.`);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new EnvError(`${name} must be a full URL (got "${value}").`);
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new EnvError(`${name} must start with http:// or https://.`);
  return value.replace(/\/+$/, "");
}

export function requireKey(name: string, value: string | undefined): string {
  if (!value || !value.trim()) throw new EnvError(`${name} is not set. Copy .env.example to .env.local and fill it in.`);
  // A secret/service-role key must never be shipped to browsers.
  if (/^sb_secret_/.test(value) || /service_role/.test(decodeJwtRole(value) ?? "")) {
    throw new EnvError(`${name} looks like a SECRET key. Use the publishable (anon) key here.`);
  }
  return value;
}

function decodeJwtRole(value: string): string | null {
  const part = value.split(".")[1];
  if (!part) return null;
  try {
    const json = JSON.parse(atob(part.replace(/-/g, "+").replace(/_/g, "/")));
    return typeof json.role === "string" ? json.role : null;
  } catch {
    return null;
  }
}

/**
 * Base URL for auth email links. In production it must be set (otherwise
 * confirmation and reset emails would point at localhost).
 */
export function resolveSiteUrl(value: string | undefined, nodeEnv: string | undefined): string {
  if (value && value.trim()) return requireUrl("NEXT_PUBLIC_SITE_URL", value);
  if (nodeEnv === "production") throw new EnvError("NEXT_PUBLIC_SITE_URL must be set in production (used in sign-up and password emails).");
  return "http://localhost:3000";
}

export const supabaseUrl = () => requireUrl("NEXT_PUBLIC_SUPABASE_URL", process.env.NEXT_PUBLIC_SUPABASE_URL);
export const supabasePublishableKey = () => requireKey("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
export const siteUrl = () => resolveSiteUrl(process.env.NEXT_PUBLIC_SITE_URL, process.env.NODE_ENV);
