import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { ALL_LOCALES, LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/config";
import { supabaseUrl, supabasePublishableKey } from "@/lib/env";

/** Paths that require a signed-in user (optimistic check only — pages and actions re-check). */
const PROTECTED_PREFIXES = ["/dashboard", "/onboarding", "/account", "/notifications", "/reset-password", "/customer", "/provider", "/admin", "/messages", "/book"];
/** Auth pages a signed-in user should skip. */
const GUEST_ONLY = ["/login", "/signup", "/forgot-password"];
/** Never locale-rewritten: route handlers and non-page endpoints. */
const NO_REWRITE_PREFIXES = ["/auth/", "/api/"];

const startsWithSegment = (path: string, prefix: string) =>
  path === prefix || path.startsWith(`${prefix}/`);

/**
 * Runs on every page request:
 *  1. Refreshes the Supabase session cookie (official @supabase/ssr pattern).
 *  2. Rewrites `/x` → `/{locale}/x` from the locale cookie (URL stays unprefixed).
 *  3. Redirects signed-out users away from protected areas.
 */
export async function updateSession(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  // Canonicalise: a visible /en/... URL redirects to the unprefixed path.
  const prefixed = ALL_LOCALES.find((l) => startsWithSegment(pathname, `/${l}`));
  if (prefixed) {
    const url = request.nextUrl.clone();
    url.pathname = pathname.slice(prefixed.length + 1) || "/";
    return NextResponse.redirect(url);
  }

  const shouldRewrite = !NO_REWRITE_PREFIXES.some((p) => pathname.startsWith(p));
  const locale = resolveLocale(request.cookies.get(LOCALE_COOKIE)?.value);
  const rewriteUrl = request.nextUrl.clone();
  rewriteUrl.pathname = `/${locale}${pathname === "/" ? "" : pathname}`;

  const makeResponse = () =>
    shouldRewrite ? NextResponse.rewrite(rewriteUrl, { request }) : NextResponse.next({ request });

  let response = makeResponse();

  const supabase = createServerClient(
    supabaseUrl(),
    supabasePublishableKey(),
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet, headers) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
          response = makeResponse();
          cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
          // Auth-cookie responses must never be cached by a CDN.
          Object.entries(headers ?? {}).forEach(([key, value]) => response.headers.set(key, value));
        },
      },
    },
  );

  // Do not run code between createServerClient and getClaims(): it refreshes
  // the session and verifies the JWT.
  const { data } = await supabase.auth.getClaims();
  const isSignedIn = Boolean(data?.claims?.sub);

  const redirectTo = (path: string, params?: Record<string, string>) => {
    const url = request.nextUrl.clone();
    url.pathname = path;
    url.search = params ? `?${new URLSearchParams(params)}` : "";
    const redirect = NextResponse.redirect(url);
    // Carry refreshed auth cookies over to the redirect response.
    response.cookies.getAll().forEach((c) => redirect.cookies.set(c));
    return redirect;
  };

  if (!isSignedIn && PROTECTED_PREFIXES.some((p) => startsWithSegment(pathname, p))) {
    return redirectTo("/login", { next: `${pathname}${search}` });
  }
  if (isSignedIn && GUEST_ONLY.some((p) => startsWithSegment(pathname, p))) {
    return redirectTo("/dashboard");
  }

  return response;
}
