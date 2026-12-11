import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";
import { APP_TIME_ZONE, type Locale } from "./config";

const INTL_LOCALE: Record<Locale, string> = { en: "en-PK", ur: "ur-PK" };

/** Formats whole rupees, e.g. 2500 → "Rs 2,500". */
export function formatPKR(amount: number, locale: Locale = "en"): string {
  return new Intl.NumberFormat(INTL_LOCALE[locale], {
    style: "currency",
    currency: "PKR",
    maximumFractionDigits: 0,
  }).format(amount);
}

/** Interprets any instant in Pakistan time. */
export function toKarachi(date: Date | string | number): TZDate {
  return new TZDate(new Date(date), APP_TIME_ZONE);
}

/** Formats an instant in Asia/Karachi, regardless of server or browser timezone. */
export function formatKarachi(date: Date | string | number, pattern = "d MMM yyyy, h:mm a"): string {
  return format(toKarachi(date), pattern);
}
