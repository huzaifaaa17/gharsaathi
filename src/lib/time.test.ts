import { describe, expect, it } from "vitest";
import { addDays, earliestBookableStart, formatDuration, formatTime, isLocalTime, isoToKarachiLocal, karachiLocalToIso, karachiToday } from "./time";

describe("Karachi time helpers", () => {
  it("reads datetime-local values as Pakistan time (UTC+5)", () => {
    expect(karachiLocalToIso("2026-12-20T10:30")).toBe("2026-12-20T05:30:00.000Z");
    expect(karachiLocalToIso("2026-12-20T02:00")).toBe("2026-12-19T21:00:00.000Z");
  });

  it("round-trips through datetime-local strings", () => {
    expect(isoToKarachiLocal("2026-12-19T21:00:00.000Z")).toBe("2026-12-20T02:00");
    expect(isoToKarachiLocal(karachiLocalToIso("2027-03-01T23:45"))).toBe("2027-03-01T23:45");
  });

  it("rejects malformed and impossible dates", () => {
    expect(() => karachiLocalToIso("2026-02-31T10:00")).toThrow();
    expect(() => karachiLocalToIso("20-12-2026 10:00")).toThrow();
  });

  it("uses the Karachi calendar date for today", () => {
    // 20:00 UTC is already 01:00 the next day in Karachi.
    expect(karachiToday(new Date("2026-12-10T20:00:00Z"))).toBe("2026-12-11");
  });

  it("adds days across month and year ends", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
    expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
  });

  it("formats times and durations", () => {
    expect(formatTime("09:00:00")).toBe("9:00 AM");
    expect(formatTime("12:30")).toBe("12:30 PM");
    expect(formatTime("00:15")).toBe("12:15 AM");
    expect(formatDuration(90)).toBe("1 h 30 min");
    expect(formatDuration(45)).toBe("45 min");
    expect(isLocalTime("24:00")).toBe(false);
  });
});

describe("earliestBookableStart", () => {
  it("is one hour after the given time, in Karachi wall-clock time", () => {
    expect(earliestBookableStart(Date.parse("2026-12-11T08:00:00Z"))).toBe("2026-12-11T14:00");
  });
});
