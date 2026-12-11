import { NextResponse, type NextRequest } from "next/server";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { safeNextPath } from "@/features/auth/schemas";

const EMAIL_LINK_TYPES: readonly EmailOtpType[] = ["signup", "email", "recovery", "invite", "magiclink", "email_change"];

/**
 * Landing point for links in auth emails (sign-up confirmation, password
 * recovery, email change). Supports both the token-hash link format
 * (`?token_hash=…&type=…`) and the PKCE code exchange (`?code=…`).
 * On success the session cookie is set and the user continues to `next`
 * (same-site paths only).
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;
  const code = searchParams.get("code");
  const defaultNext = type === "recovery" ? "/reset-password" : "/onboarding";
  const next = safeNextPath(searchParams.get("next"), defaultNext);

  const supabase = await createClient();
  let ok = false;

  if (tokenHash && type && EMAIL_LINK_TYPES.includes(type)) {
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    ok = !error;
  } else if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    ok = !error;
  }

  const target = new URL(ok ? (type === "recovery" ? "/reset-password" : next) : "/login?error=link", origin);
  return NextResponse.redirect(target);
}
