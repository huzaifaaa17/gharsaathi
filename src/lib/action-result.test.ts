import { describe, expect, it } from "vitest";
import { dbErrorMessage } from "./action-result";

describe("dbErrorMessage", () => {
  it("shows readable messages raised by our database functions", () => {
    expect(dbErrorMessage({ code: "GS004", message: "That time is already booked." })).toBe("That time is already booked.");
    expect(dbErrorMessage({ code: "22023", message: "Choose at least one working day." })).toBe("Choose at least one working day.");
  });

  it("hides internal details such as table or constraint names", () => {
    expect(dbErrorMessage({ code: "22023", message: "bad value for public.bookings" })).not.toContain("public.bookings");
    expect(dbErrorMessage({ code: "42501", message: "new row violates row-level security policy for table \"bookings\"" })).toBe(
      "You are not allowed to do this.",
    );
    expect(dbErrorMessage({ code: "XX000", message: "internal" })).toBe("Something went wrong. Please try again.");
  });

  it("treats exclusion-constraint conflicts as double bookings", () => {
    expect(dbErrorMessage({ code: "23P01", message: "conflicting key value violates exclusion constraint" })).toMatch(/already booked/);
  });

  it("lets callers override messages per code", () => {
    expect(dbErrorMessage({ code: "GS001", message: "x" }, { GS001: "Verify first." })).toBe("Verify first.");
  });
});
