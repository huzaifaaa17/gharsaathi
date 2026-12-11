/**
 * Locale configuration. Pure module: safe to import from proxy, server and client.
 *
 * Locale is chosen by cookie, never by URL prefix. The proxy rewrites
 * `/providers` → `/en/providers` internally so the root layout can read the
 * locale from `next/root-params` without touching cookies.
 *
 * To launch Urdu: add `ur.json`, then add "ur" to ENABLED_LOCALES.
 */
export const ALL_LOCALES = ["en", "ur"] as const;
export type Locale = (typeof ALL_LOCALES)[number];

export const ENABLED_LOCALES: readonly Locale[] = ["en"];
export const DEFAULT_LOCALE: Locale = "en";

export const LOCALE_COOKIE = "gs_locale";
/** One year, so the preference persists across sessions. */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export const LOCALE_DIRECTION: Record<Locale, "ltr" | "rtl"> = {
  en: "ltr",
  ur: "rtl",
};

export function isEnabledLocale(value: unknown): value is Locale {
  return typeof value === "string" && (ENABLED_LOCALES as readonly string[]).includes(value);
}

/** Cookie value → enabled locale, falling back to the default. */
export function resolveLocale(value: string | undefined | null): Locale {
  return isEnabledLocale(value) ? value : DEFAULT_LOCALE;
}

export const APP_TIME_ZONE = "Asia/Karachi";
