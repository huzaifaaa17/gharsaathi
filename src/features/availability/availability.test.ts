import { describe, expect, it } from "vitest";
import { availabilitySlotSchema, daysOffSchema, overlapsExisting, timeOffSchema, weekdaySchema, wholeDaysOf } from "./schemas";

describe("availabilitySlotSchema", () => {
  it("accepts several weekdays with a valid window", () => {
    const r = availabilitySlotSchema.safeParse({ weekdays: ["1", "2"], startTime: "09:00:00", endTime: "17:00" });
    expect(r.success).toBe(true);
    expect(r.data).toEqual({ weekdays: [1, 2], startTime: "09:00", endTime: "17:00" });
  });

  it("rejects empty days and reversed times", () => {
    expect(availabilitySlotSchema.safeParse({ weekdays: [], startTime: "09:00", endTime: "17:00" }).success).toBe(false);
    expect(availabilitySlotSchema.safeParse({ weekdays: [1], startTime: "17:00", endTime: "09:00" }).success).toBe(false);
    expect(availabilitySlotSchema.safeParse({ weekdays: [7], startTime: "09:00", endTime: "10:00" }).success).toBe(false);
  });
});

describe("timeOffSchema", () => {
  it("converts Karachi times to instants", () => {
    const r = timeOffSchema.safeParse({ startsAt: "2026-12-24T00:00", endsAt: "2026-12-26T00:00", reason: " Family wedding " });
    expect(r.success).toBe(true);
    expect(r.data).toEqual({ startsAt: "2026-12-23T19:00:00.000Z", endsAt: "2026-12-25T19:00:00.000Z", reason: "Family wedding" });
  });

  it("rejects reversed ranges and ranges over a year", () => {
    expect(timeOffSchema.safeParse({ startsAt: "2026-12-26T00:00", endsAt: "2026-12-24T00:00" }).success).toBe(false);
    expect(timeOffSchema.safeParse({ startsAt: "2026-12-01T00:00", endsAt: "2028-01-01T00:00" }).success).toBe(false);
  });
});

describe("overlapsExisting", () => {
  const slots = [{ weekday: 1, startTime: "09:00:00", endTime: "13:00:00" }];
  it("detects overlap on the same day only", () => {
    expect(overlapsExisting(slots, 1, "12:00", "15:00")).toBe(true);
    expect(overlapsExisting(slots, 2, "12:00", "15:00")).toBe(false);
  });
  it("allows back-to-back windows", () => {
    expect(overlapsExisting(slots, 1, "13:00", "17:00")).toBe(false);
  });
});

describe("daysOffSchema", () => {
  it("covers whole Karachi days, both dates included", () => {
    const r = daysOffSchema.safeParse({ startDate: "2026-12-24", endDate: "2026-12-26", reason: " Eid " });
    expect(r.success).toBe(true);
    // 24 Dec 00:00 PKT to 27 Dec 00:00 PKT.
    expect(r.data).toEqual({ startsAt: "2026-12-23T19:00:00.000Z", endsAt: "2026-12-26T19:00:00.000Z", reason: "Eid" });
  });

  it("allows a single day (same date twice)", () => {
    const r = daysOffSchema.safeParse({ startDate: "2026-12-31", endDate: "2026-12-31" });
    expect(r.success).toBe(true);
    expect(r.data).toMatchObject({ startsAt: "2026-12-30T19:00:00.000Z", endsAt: "2026-12-31T19:00:00.000Z" });
  });

  it("rejects reversed, missing, impossible and over-a-year ranges", () => {
    expect(daysOffSchema.safeParse({ startDate: "2026-12-26", endDate: "2026-12-24" }).success).toBe(false);
    expect(daysOffSchema.safeParse({ startDate: "", endDate: "2026-12-24" }).success).toBe(false);
    expect(daysOffSchema.safeParse({ startDate: "2026-02-31", endDate: "2026-03-02" }).success).toBe(false);
    expect(daysOffSchema.safeParse({ startDate: "2026-01-01", endDate: "2027-01-02" }).success).toBe(false);
  });
});

describe("wholeDaysOf", () => {
  it("recognises midnight-to-midnight entries", () => {
    expect(wholeDaysOf("2026-12-23T19:00:00.000Z", "2026-12-26T19:00:00.000Z")).toEqual({ first: "2026-12-24", last: "2026-12-26" });
    expect(wholeDaysOf("2026-12-30T19:00:00.000Z", "2026-12-31T19:00:00.000Z")).toEqual({ first: "2026-12-31", last: "2026-12-31" });
  });
  it("returns null for time off with specific hours", () => {
    expect(wholeDaysOf("2026-12-24T04:00:00.000Z", "2026-12-24T09:00:00.000Z")).toBeNull();
  });
});

describe("weekdaySchema", () => {
  it("accepts 0 to 6 only", () => {
    expect(weekdaySchema.safeParse(0).success).toBe(true);
    expect(weekdaySchema.safeParse("6").success).toBe(true);
    expect(weekdaySchema.safeParse(7).success).toBe(false);
    expect(weekdaySchema.safeParse(-1).success).toBe(false);
    expect(weekdaySchema.safeParse(1.5).success).toBe(false);
  });
});
