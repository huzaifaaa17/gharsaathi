import { describe, expect, it } from "vitest";
import { availabilitySlotSchema, overlapsExisting, timeOffSchema } from "./schemas";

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
