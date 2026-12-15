// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { checkEmailDomain, isDisposable, isLocalSupabase, type MxResolver } from "./email-domain";

const err = (code: string) => Object.assign(new Error(code), { code });

function resolver(mx: MxResolver["resolveMx"], addr: MxResolver["resolveAddress"] = async () => []): MxResolver {
  return { resolveMx: vi.fn(mx), resolveAddress: vi.fn(addr) };
}
const hasMx = resolver(async () => [{ exchange: "mx.example.net", priority: 10 }]);

describe("checkEmailDomain", () => {
  it("accepts a domain with mail servers", async () => {
    expect(await checkEmailDomain("ayesha@company.pk", { resolver: hasMx })).toEqual({ ok: true });
  });

  it("suggests the right spelling for common typos, without a DNS lookup", async () => {
    const r = resolver(async () => []);
    const result = await checkEmailDomain("ayesha@gmial.com", { resolver: r });
    expect(result).toMatchObject({ ok: false, reason: "typo", message: "Did you mean ayesha@gmail.com?" });
    expect(r.resolveMx).not.toHaveBeenCalled();
  });

  it("refuses disposable inboxes, including their subdomains", async () => {
    expect(await checkEmailDomain("x@mailinator.com", { resolver: hasMx })).toMatchObject({ ok: false, reason: "disposable" });
    expect(await checkEmailDomain("x@inbox.yopmail.com", { resolver: hasMx })).toMatchObject({ ok: false, reason: "disposable" });
    expect(isDisposable("gmail.com")).toBe(false);
  });

  it("refuses a domain that does not exist", async () => {
    const r = resolver(async () => Promise.reject(err("ENOTFOUND")), async () => Promise.reject(err("ENOTFOUND")));
    expect(await checkEmailDomain("a@no-such-domain-xyz.pk", { resolver: r })).toMatchObject({ ok: false, reason: "noMail" });
  });

  it("refuses a domain that declares it takes no mail (null MX)", async () => {
    const r = resolver(async () => [{ exchange: "", priority: 0 }]);
    expect(await checkEmailDomain("a@nomail.pk", { resolver: r })).toMatchObject({ ok: false, reason: "noMail" });
  });

  it("falls back to the address record when there is no MX", async () => {
    const withA = resolver(async () => Promise.reject(err("ENODATA")), async () => ["203.0.113.5"]);
    expect(await checkEmailDomain("a@small-host.pk", { resolver: withA })).toEqual({ ok: true });
    const withoutA = resolver(async () => Promise.reject(err("ENODATA")), async () => []);
    expect(await checkEmailDomain("a@small-host.pk", { resolver: withoutA })).toMatchObject({ ok: false, reason: "noMail" });
  });

  it("never blocks sign-up because of a DNS problem on our side", async () => {
    for (const code of ["ETIMEOUT", "ESERVFAIL", "ECONNREFUSED"]) {
      const r = resolver(async () => Promise.reject(err(code)));
      expect(await checkEmailDomain("a@company.pk", { resolver: r })).toEqual({ ok: true });
    }
  });

  it("refuses addresses without a proper domain", async () => {
    expect(await checkEmailDomain("a@localhostonly", { resolver: hasMx })).toMatchObject({ ok: false, reason: "noMail" });
  });

  it("allows reserved test domains only against a local Supabase", async () => {
    expect(await checkEmailDomain("e2e@gharsaathi.test", { resolver: hasMx, allowReserved: true })).toEqual({ ok: true });
    expect(await checkEmailDomain("e2e@gharsaathi.test", { resolver: hasMx, allowReserved: false })).toMatchObject({ ok: false });
    expect(await checkEmailDomain("a@example.com", { resolver: hasMx, allowReserved: false })).toMatchObject({ ok: false });
  });
});

describe("isLocalSupabase", () => {
  it("recognises local stacks only", () => {
    expect(isLocalSupabase("http://127.0.0.1:54321")).toBe(true);
    expect(isLocalSupabase("http://localhost:54321")).toBe(true);
    expect(isLocalSupabase("https://abcdefgh.supabase.co")).toBe(false);
    expect(isLocalSupabase("https://localhost.evil.com")).toBe(false);
    expect(isLocalSupabase(undefined)).toBe(false);
  });
});
