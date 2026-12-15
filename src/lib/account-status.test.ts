import { describe, expect, it } from "vitest";
import { accountStatus } from "./account-status";

const NOW = Date.parse("2026-12-16T12:00:00Z");

describe("accountStatus", () => {
  it("is active without a suspension or deletion", () => {
    expect(accountStatus({ suspended_at: null, deleted_at: null }, NOW)).toBe("active");
    expect(accountStatus(null, NOW)).toBe("active");
  });
  it("is suspended while a timed suspension runs, and active once it ends", () => {
    const s = { suspended_at: "2026-12-15T12:00:00Z", suspended_until: "2026-12-17T12:00:00Z" };
    expect(accountStatus(s, NOW)).toBe("suspended");
    expect(accountStatus(s, Date.parse("2026-12-17T12:00:01Z"))).toBe("active");
  });
  it("is suspended without an end until reinstated", () => {
    expect(accountStatus({ suspended_at: "2026-12-15T12:00:00Z", suspended_until: null }, NOW)).toBe("suspended");
  });
  it("deletion wins over suspension", () => {
    expect(accountStatus({ suspended_at: "2026-12-15T12:00:00Z", deleted_at: "2026-12-16T00:00:00Z" }, NOW)).toBe("deleted");
  });
});
