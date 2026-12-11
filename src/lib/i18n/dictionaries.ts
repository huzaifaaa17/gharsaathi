import "server-only";
import { lang } from "next/root-params";
import type en from "./dictionaries/en.json";
import { resolveLocale, type Locale } from "./config";

/** English is the source of truth; every other dictionary must match its shape. */
export type Dictionary = typeof en;

const dictionaries: Partial<Record<Locale, () => Promise<Dictionary>>> = {
  en: () => import("./dictionaries/en.json").then((m) => m.default),
  // ur: () => import("./dictionaries/ur.json").then((m) => m.default),
};

/** Current request locale, from the internal [lang] root segment. */
export async function getLocale(): Promise<Locale> {
  return resolveLocale(await lang());
}

export async function getDictionary(locale?: Locale): Promise<Dictionary> {
  const l = locale ?? (await getLocale());
  return (dictionaries[l] ?? dictionaries.en!)();
}
