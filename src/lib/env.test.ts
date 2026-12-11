import { describe, expect, it } from "vitest";
import { EnvError, requireKey, requireUrl, resolveSiteUrl } from "./env";

const fakeJwt = (role: string) => `x.${btoa(JSON.stringify({ role })).replace(/=+$/, "")}.y`;

describe("env validation", () => {
  it("requires Supabase URL to be a full http(s) URL", () => {
    expect(() => requireUrl("X", undefined)).toThrow(EnvError);
    expect(() => requireUrl("X", "not a url")).toThrow(/full URL/);
    expect(() => requireUrl("X", "ftp://host")).toThrow(/http/);
    expect(requireUrl("X", "https://abc.supabase.co/")).toBe("https://abc.supabase.co");
  });

  it("refuses secret keys where a publishable key belongs", () => {
    expect(() => requireKey("K", "")).toThrow(EnvError);
    expect(() => requireKey("K", "sb_secret_abc")).toThrow(/SECRET/);
    expect(() => requireKey("K", fakeJwt("service_role"))).toThrow(/SECRET/);
    expect(requireKey("K", "sb_publishable_abc")).toBe("sb_publishable_abc");
    expect(requireKey("K", fakeJwt("anon"))).toBe(fakeJwt("anon"));
  });

  it("needs a site URL in production but defaults in development", () => {
    expect(resolveSiteUrl(undefined, "development")).toBe("http://localhost:3000");
    expect(() => resolveSiteUrl(undefined, "production")).toThrow(/production/);
    expect(resolveSiteUrl("https://gharsaathi.pk/", "production")).toBe("https://gharsaathi.pk");
  });
});
