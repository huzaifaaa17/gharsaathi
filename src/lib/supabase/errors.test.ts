import { describe, expect, it } from "vitest";
import { isAbortedRequest, throwSupabaseError } from "./errors";

describe("throwSupabaseError", () => {
  it("re-throws aborted requests as AbortError (ignored by Next.js)", () => {
    const aborted = { message: "AbortError: This operation was aborted", details: "AbortError: ...", hint: null, code: "" };
    expect(isAbortedRequest(aborted)).toBe(true);
    expect(() => throwSupabaseError(aborted)).toThrow(expect.objectContaining({ name: "AbortError" }));
  });

  it("re-throws real database errors unchanged", () => {
    const real = { message: "column x does not exist", details: null, hint: null, code: "42703" };
    expect(isAbortedRequest(real)).toBe(false);
    expect(() => throwSupabaseError(real)).toThrow(expect.objectContaining({ code: "42703" }));
  });
});
