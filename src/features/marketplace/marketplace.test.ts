import { describe, expect, it } from "vitest";
import { PAGE_SIZE, filtersToQuery, isSectionSlug, parseFilters, toSearchArgs } from "./search";

describe("parseFilters", () => {
  it("keeps valid filters and drops invalid ones", () => {
    const f = parseFilters({ city: "2", unit: "hourly", min: "500", max: "abc", rating: "9", service: "Cooking!", sort: "price", page: "3" });
    expect(f).toMatchObject({ city: 2, unit: "hourly", min: 500, max: undefined, rating: undefined, service: undefined, sort: "price", page: 3 });
  });

  it("defaults sort, page and duration", () => {
    expect(parseFilters({})).toMatchObject({ sort: "rating", page: 1, duration: 60, police: false, qualified: false });
  });

  it("ignores unknown pricing units and bad dates", () => {
    expect(parseFilters({ unit: "weekly", date: "2026-13-45x" })).toMatchObject({ unit: undefined, date: undefined });
  });
});

describe("toSearchArgs", () => {
  it("maps the section and converts availability to a Karachi instant", () => {
    const args = toSearchArgs("nurses", parseFilters({ date: "2026-12-20", time: "10:00", page: "2", qualified: "1" }));
    expect(args.p_section).toBe("nurse");
    expect(args.p_available_at).toBe("2026-12-20T05:00:00.000Z");
    expect(args.p_offset).toBe(PAGE_SIZE);
    expect(args.p_qualified).toBe(true);
  });

  it("leaves boolean filters unset when off", () => {
    const args = toSearchArgs(null, parseFilters({}));
    expect(args.p_section).toBeUndefined();
    expect(args.p_police_verified).toBeUndefined();
    expect(args.p_available_at).toBeUndefined();
  });
});

describe("filtersToQuery", () => {
  it("omits defaults and maps names", () => {
    const f = parseFilters({ city: "1", livein: "1" });
    expect(filtersToQuery(f)).toBe("?city=1&livein=1");
    expect(filtersToQuery(f, { page: 2 })).toBe("?city=1&livein=1&page=2");
    expect(filtersToQuery(parseFilters({}))).toBe("");
  });
});

describe("isSectionSlug", () => {
  it("recognises sections only", () => {
    expect(isSectionSlug("elderly-care")).toBe(true);
    expect(isSectionSlug("admin")).toBe(false);
  });
});
