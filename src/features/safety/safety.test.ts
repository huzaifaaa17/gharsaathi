import { describe, expect, it } from "vitest";
import { dbErrorMessage } from "@/lib/action-result";
import { reportSchema } from "@/features/reports/schemas";
import { parseReviewFilter, replySchema } from "@/features/reviews/schemas";
import { EMERGENCY_CONTACTS, telHref } from "./emergency";
import { blockSchema } from "./schemas";

const UUID = "c0000000-0000-4000-8000-000000000001";

describe("emergency contacts", () => {
  it("lists Police 15 and Rescue 1122 first", () => {
    expect(EMERGENCY_CONTACTS[0]).toMatchObject({ name: "Police", number: "15" });
    expect(EMERGENCY_CONTACTS[1]).toMatchObject({ number: "1122" });
  });
  it("has unique numbers made of digits", () => {
    const numbers = EMERGENCY_CONTACTS.map((c) => c.number);
    expect(new Set(numbers).size).toBe(numbers.length);
    for (const n of numbers) expect(n).toMatch(/^\d{2,4}$/);
  });
  it("builds tel: links", () => {
    expect(telHref("1122")).toBe("tel:1122");
    expect(telHref("+92 300-1234567")).toBe("tel:+923001234567");
  });
});

describe("blocking", () => {
  it("needs a valid user id", () => {
    expect(blockSchema.safeParse({ userId: "nope" }).success).toBe(false);
    expect(blockSchema.safeParse({ userId: UUID }).success).toBe(true);
  });
  it("treats an empty reason as none and limits its length", () => {
    expect(blockSchema.parse({ userId: UUID, reason: "  " }).reason).toBeUndefined();
    expect(blockSchema.safeParse({ userId: UUID, reason: "x".repeat(501) }).success).toBe(false);
  });
  it("shows a readable message for blocked contact (GS005)", () => {
    expect(dbErrorMessage({ code: "GS005", message: "You cannot contact this person" })).toBe("You cannot contact this person");
    expect(dbErrorMessage({ code: "GS005", message: "public.user_blocks violates" })).toBe("You cannot contact this person.");
  });
});

describe("reports", () => {
  it("accepts a review or a message as the subject", () => {
    expect(reportSchema.safeParse({ reviewId: UUID, reason: "inappropriate_content", details: "Fake review text here" }).success).toBe(true);
    expect(reportSchema.safeParse({ messageId: 42, reason: "harassment", details: "Rude message sent to me" }).success).toBe(true);
  });
  it("needs a subject and enough detail", () => {
    expect(reportSchema.safeParse({ reason: "other", details: "Nothing to point at" }).success).toBe(false);
    expect(reportSchema.safeParse({ reportedUserId: UUID, reason: "other", details: "short" }).success).toBe(false);
  });
});

describe("reviews", () => {
  it("limits reply length", () => {
    expect(replySchema.safeParse({ reviewId: UUID, reply: "Thank you!" }).success).toBe(true);
    expect(replySchema.safeParse({ reviewId: UUID, reply: "x".repeat(1001) }).success).toBe(false);
  });
  it("parses moderation filters", () => {
    expect(parseReviewFilter("reported")).toBe("reported");
    expect(parseReviewFilter("drop table")).toBe("all");
  });
});
