"use server";

import { cookies } from "next/headers";
import { isEnabledLocale, LOCALE_COOKIE, LOCALE_COOKIE_MAX_AGE } from "@/lib/i18n/config";
import { createClient } from "@/lib/supabase/server";

/** Persists the language choice in a 1-year cookie and, if signed in, on the profile. */
export async function setLocaleAction(locale: string): Promise<{ ok: boolean }> {
  if (!isEnabledLocale(locale)) return { ok: false };

  (await cookies()).set(LOCALE_COOKIE, locale, {
    path: "/",
    sameSite: "lax",
    maxAge: LOCALE_COOKIE_MAX_AGE,
    secure: process.env.NODE_ENV === "production",
  });

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (userId) {
    await supabase.from("profiles").update({ locale }).eq("id", userId);
  }
  return { ok: true };
}
