import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const getCurrentUser = vi.fn();
const getMyOnboarding = vi.fn();
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: () => getCurrentUser() }));
vi.mock("@/features/onboarding/queries", () => ({ getMyOnboarding: () => getMyOnboarding() }));

const { landingPath } = await import("./landing");

const signedIn = (roles: string[], complete: boolean) => {
  getCurrentUser.mockResolvedValue({ id: "u1", roles });
  getMyOnboarding.mockResolvedValue({ user: { id: "u1", roles }, onboarding: { complete } });
};

beforeEach(() => {
  getCurrentUser.mockReset();
  getMyOnboarding.mockReset();
});

describe("landingPath", () => {
  it("keeps an explicit safe next path without touching the database", async () => {
    expect(await landingPath("/customer/bookings")).toBe("/customer/bookings");
    expect(getCurrentUser).not.toHaveBeenCalled();
  });

  it("sends unfinished accounts straight to onboarding", async () => {
    signedIn(["customer"], false);
    expect(await landingPath(undefined)).toBe("/onboarding");
  });

  it("sends a single-role account straight to its dashboard", async () => {
    signedIn(["customer"], true);
    expect(await landingPath("/dashboard")).toBe("/customer");
  });

  it("rejects unsafe next paths before resolving", async () => {
    signedIn(["customer"], true);
    expect(await landingPath("https://evil.com")).toBe("/customer");
  });

  it("falls back to /dashboard when the session or lookup is unavailable", async () => {
    getCurrentUser.mockResolvedValue(null);
    expect(await landingPath(undefined)).toBe("/dashboard");
    getCurrentUser.mockRejectedValue(new Error("network"));
    expect(await landingPath(undefined)).toBe("/dashboard");
  });
});
