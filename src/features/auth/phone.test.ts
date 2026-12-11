import { describe, expect, it } from "vitest";
import { formatPakistaniMobile, normalizePakistaniMobile } from "./phone";

describe("normalizePakistaniMobile", () => {
  it.each([
    ["03001234567", "+923001234567"],
    ["0300 1234567", "+923001234567"],
    ["0300-1234567", "+923001234567"],
    ["923001234567", "+923001234567"],
    ["+92 300 1234567", "+923001234567"],
    ["3001234567", "+923001234567"],
  ])("normalises %s", (input, expected) => {
    expect(normalizePakistaniMobile(input)).toBe(expected);
  });

  it.each(["", "0421234567", "+14155552671", "0300123456", "03001234567890", "abc"])(
    "rejects %s",
    (input) => {
      expect(normalizePakistaniMobile(input)).toBeNull();
    },
  );
});

describe("formatPakistaniMobile", () => {
  it("formats E.164 for display", () => {
    expect(formatPakistaniMobile("+923001234567")).toBe("0300 1234567");
  });
});
