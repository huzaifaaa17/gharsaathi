import { describe, expect, it } from "vitest";
import { badgeCount, notificationCategory, parseNotificationFilter, safeNotificationLink, shouldToast } from "./format";

describe("notification categories", () => {
  it.each([
    ["booking.requested", "booking"],
    ["booking.reminder", "booking"],
    ["message.new", "message"],
    ["identity.verified", "verification"],
    ["credential.rejected", "verification"],
    ["police.completed", "verification"],
    ["review.reply", "review"],
    ["report.updated", "safety"],
    ["job.offer", "job"],
    ["listing.blocked", "listing"],
    ["service.disabled", "listing"],
    ["something_else", "other"],
  ])("%s → %s", (type, category) => {
    expect(notificationCategory(type)).toBe(category);
  });

  it("does not toast messages (the Messages link does) but toasts everything else", () => {
    expect(shouldToast("message.new")).toBe(false);
    expect(shouldToast("booking.confirmed")).toBe(true);
    expect(shouldToast("booking.reminder")).toBe(true);
  });
});

describe("safeNotificationLink", () => {
  it("allows same-site paths", () => {
    expect(safeNotificationLink("/customer/bookings/1")).toBe("/customer/bookings/1");
  });
  it.each(["https://evil.example", "//evil.example", "/\\evil.example", "javascript:alert(1)", "", null, undefined])("rejects %s", (l) => {
    expect(safeNotificationLink(l)).toBeNull();
  });
});

describe("helpers", () => {
  it("caps badge counts", () => {
    expect(badgeCount(5)).toBe("5");
    expect(badgeCount(100)).toBe("99+");
  });
  it("parses the filter", () => {
    expect(parseNotificationFilter("unread")).toBe("unread");
    expect(parseNotificationFilter("bogus")).toBe("all");
    expect(parseNotificationFilter(undefined)).toBe("all");
  });
});
