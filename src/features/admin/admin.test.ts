import { describe, expect, it } from "vitest";
import { auditTargetHref, summariseChange } from "./audit";
import {
  parseAuditFilters,
  parseBookingFilters,
  parsePage,
  parseUserFilters,
  paymentStatusSchema,
  reasonSchema,
  reportUpdateSchema,
  setRoleSchema,
  suspendSchema,
  toQuery,
} from "./schemas";

const ID = "b0000000-0000-4000-8000-000000000002";

describe("reason rules", () => {
  it("requires at least 5 characters after trimming", () => {
    expect(reasonSchema.safeParse({ reason: "   abc  " }).success).toBe(false);
    expect(reasonSchema.safeParse({ reason: "  fake documents " }).data?.reason).toBe("fake documents");
  });
  it("caps reasons at 500 characters", () => {
    expect(reasonSchema.safeParse({ reason: "x".repeat(501) }).success).toBe(false);
  });
  it("suspension needs a valid user id and a reason", () => {
    expect(suspendSchema.safeParse({ userId: "not-a-uuid", suspend: true, reason: "Repeated no-shows" }).success).toBe(false);
    expect(suspendSchema.safeParse({ userId: ID, suspend: true, reason: "" }).success).toBe(false);
    expect(suspendSchema.safeParse({ userId: ID, suspend: true, reason: "Repeated no-shows" }).success).toBe(true);
  });
  it("only known roles can be granted", () => {
    expect(setRoleSchema.safeParse({ userId: ID, role: "superadmin", grant: true, reason: "Promote" }).success).toBe(false);
    expect(setRoleSchema.safeParse({ userId: ID, role: "nurse", grant: true, reason: "Requested by user" }).success).toBe(true);
  });
  it("payment status must be a known value", () => {
    expect(paymentStatusSchema.safeParse({ bookingId: ID, status: "refunded", reason: "Customer paid" }).success).toBe(false);
    expect(paymentStatusSchema.safeParse({ bookingId: ID, status: "paid", reason: "Customer paid cash" }).success).toBe(true);
  });
});

describe("report updates", () => {
  it("allows moving to review without a note", () => {
    expect(reportUpdateSchema.safeParse({ reportId: ID, status: "in_review" }).success).toBe(true);
  });
  it("requires an outcome note to resolve or dismiss", () => {
    for (const status of ["resolved", "dismissed"] as const) {
      const r = reportUpdateSchema.safeParse({ reportId: ID, status, note: "ok" });
      expect(r.success).toBe(false);
      expect(r.error?.issues[0]?.path).toEqual(["note"]);
      expect(reportUpdateSchema.safeParse({ reportId: ID, status, note: "Spoke to both parties" }).success).toBe(true);
    }
  });
});

describe("URL filters", () => {
  it("ignores unknown values instead of failing", () => {
    expect(parseUserFilters({ role: "superadmin", status: "deleted", page: "-3" })).toEqual({ q: undefined, role: undefined, status: undefined, page: 1 });
  });
  it("keeps valid values", () => {
    expect(parseUserFilters({ q: " ayesha ", role: "nurse", status: "suspended", page: "2" })).toEqual({
      q: "ayesha",
      role: "nurse",
      status: "suspended",
      page: 2,
    });
  });
  it("accepts only a uuid for the booking user filter (it is used inside a PostgREST or= filter)", () => {
    expect(parseBookingFilters({ user: `${ID},status.eq.paid` }).user).toBeUndefined();
    expect(parseBookingFilters({ user: ID }).user).toBe(ID);
  });
  it("accepts only id-shaped audit targets and known areas", () => {
    expect(parseAuditFilters({ target: "abc%' or 1=1", area: "everything" })).toEqual({ target: undefined, area: undefined, page: 1 });
    expect(parseAuditFilters({ target: ID, area: "document" })).toEqual({ target: ID, area: "document", page: 1 });
  });
  it("parses pages defensively", () => {
    expect(parsePage({ page: ["3", "4"] })).toBe(3);
    expect(parsePage({ page: "abc" })).toBe(1);
    expect(parsePage({ page: "999999" })).toBe(1);
  });
  it("builds query strings without empty values or page 1", () => {
    expect(toQuery({ q: "a b", role: undefined, page: 1 })).toBe("?q=a+b");
    expect(toQuery({ page: 2 })).toBe("?page=2");
    expect(toQuery({})).toBe("");
  });
});

describe("audit summaries", () => {
  it("shows changed scalar fields", () => {
    expect(summariseChange({ status: "pending" }, { status: "verified" })).toBe("status: pending → verified");
  });
  it("never repeats sensitive fields such as document paths, CNIC values or notes", () => {
    const summary = summariseChange(
      { status: "pending", cnic_front_path: "u/front.jpg", review_note: "x" },
      { status: "rejected", cnic_front_path: "u/new.jpg", cnic_masked: "35202-*******-1", review_note: "blurry", phone: "+923001234567" },
    );
    expect(summary).toBe("status: pending → rejected");
  });
  it("returns null when nothing visible changed", () => {
    expect(summariseChange({ a: 1 }, { a: 1 })).toBeNull();
    expect(summariseChange(null, null)).toBeNull();
  });
  it("links audit targets to the right admin page", () => {
    expect(auditTargetHref({ targetTable: "profiles", targetId: ID })).toBe(`/admin/users/${ID}`);
    expect(auditTargetHref({ targetTable: "bookings", targetId: ID })).toBe(`/admin/bookings/${ID}`);
    expect(auditTargetHref({ targetTable: "provider_services", targetId: ID })).toBeNull();
  });
});
