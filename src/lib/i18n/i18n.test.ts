import { describe, expect, it } from "vitest";
import { isEnabledLocale, LOCALE_DIRECTION, resolveLocale } from "./config";
import { formatKarachi, formatPKR } from "./format";
import { t } from "./interpolate";

describe("locale config", () => {
  it("falls back to English for unknown or not-yet-enabled locales", () => {
    expect(resolveLocale(undefined)).toBe("en");
    expect(resolveLocale("fr")).toBe("en");
    expect(resolveLocale("ur")).toBe("en"); // Urdu exists but is not enabled yet
  });
  it("only accepts enabled locales", () => {
    expect(isEnabledLocale("en")).toBe(true);
    expect(isEnabledLocale("ur")).toBe(false);
  });
  it("marks Urdu as right-to-left", () => {
    expect(LOCALE_DIRECTION.ur).toBe("rtl");
  });
});

describe("formatting", () => {
  it("formats PKR without decimals", () => {
    expect(formatPKR(2500)).toMatch(/2,500/);
    expect(formatPKR(2500)).toMatch(/Rs|PKR/);
  });
  it("renders instants in Asia/Karachi (UTC+5) regardless of host timezone", () => {
    expect(formatKarachi("2026-01-15T04:00:00Z", "yyyy-MM-dd HH:mm")).toBe("2026-01-15 09:00");
  });
  it("interpolates placeholders", () => {
    expect(t("Welcome, {name}", { name: "Ayesha" })).toBe("Welcome, Ayesha");
    expect(t("Hi {missing}")).toBe("Hi {missing}");
  });
});
