// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const verifyOtp = vi.fn();
const exchangeCodeForSession = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ auth: { verifyOtp, exchangeCodeForSession } }),
}));

const { GET } = await import("./route");

// A self-hosted (Docker/Kubernetes) server sees its bind address as the origin.
const call = (query: string) => GET(new NextRequest(`http://0.0.0.0:3000/auth/confirm${query}`));

describe("GET /auth/confirm", () => {
  beforeEach(() => {
    verifyOtp.mockResolvedValue({ error: null });
    exchangeCodeForSession.mockResolvedValue({ error: null });
  });

  it("redirects with a relative Location, never the server's bind address", async () => {
    const res = await call("?token_hash=abc&type=signup&next=%2Fonboarding");
    expect(res.status).toBe(307);
    expect(res.headers.get("location")).toBe("/onboarding");
    expect(verifyOtp).toHaveBeenCalledWith({ type: "signup", token_hash: "abc" });
  });

  it("sends password recovery to the reset page", async () => {
    const res = await call("?token_hash=abc&type=recovery&next=%2Fdashboard");
    expect(res.headers.get("location")).toBe("/reset-password");
  });

  it("supports the PKCE code exchange", async () => {
    const res = await call("?code=xyz&next=%2Fcustomer");
    expect(exchangeCodeForSession).toHaveBeenCalledWith("xyz");
    expect(res.headers.get("location")).toBe("/customer");
  });

  it("sends a bad or expired link back to login", async () => {
    verifyOtp.mockResolvedValue({ error: new Error("expired") });
    const res = await call("?token_hash=bogus&type=email");
    expect(res.headers.get("location")).toBe("/login?error=link");
  });

  it("refuses link types that are not email links, without calling Supabase", async () => {
    const res = await call("?token_hash=x&type=admin");
    expect(res.headers.get("location")).toBe("/login?error=link");
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil.example"])("never redirects off-site (next=%s)", async (next) => {
    const res = await call(`?token_hash=abc&type=email&next=${encodeURIComponent(next)}`);
    expect(res.headers.get("location")).toBe("/onboarding");
  });
});
