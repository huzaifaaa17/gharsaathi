import { describe, expect, it } from "vitest";
import { categoriesForRoles, offerableCategoryIds } from "./eligibility";
import { formatRate } from "./labels";
import { categoryProblem, serviceSchema } from "./schemas";

const base = { title: "Home cooking", engagementType: "one_time", pricingUnit: "hourly", pricePkr: "800", sessionMinutes: "", packageSessions: "" } as const;

describe("serviceSchema", () => {
  it("accepts an hourly service and clears session fields", () => {
    const r = serviceSchema.safeParse({ ...base, categoryId: "1", sessionMinutes: "60" });
    expect(r.success).toBe(true);
    expect(r.data?.sessionMinutes).toBeNull();
    expect(r.data?.packageSessions).toBeNull();
  });

  it("requires monthly pricing for long-term work and forbids it for visits", () => {
    expect(serviceSchema.safeParse({ ...base, categoryId: 1, engagementType: "live_in" }).success).toBe(false);
    expect(serviceSchema.safeParse({ ...base, categoryId: 1, pricingUnit: "monthly" }).success).toBe(false);
    expect(serviceSchema.safeParse({ ...base, categoryId: 1, engagementType: "live_in", pricingUnit: "monthly", pricePkr: 35000 }).success).toBe(true);
  });

  it("needs a session length for sessions and a size for packages", () => {
    expect(serviceSchema.safeParse({ ...base, categoryId: 5, pricingUnit: "per_session" }).success).toBe(false);
    expect(serviceSchema.safeParse({ ...base, categoryId: 5, pricingUnit: "package", sessionMinutes: 45 }).success).toBe(false);
    const ok = serviceSchema.safeParse({ ...base, categoryId: 5, pricingUnit: "package", sessionMinutes: 45, packageSessions: 6, pricePkr: 18000 });
    expect(ok.success).toBe(true);
    expect(ok.data?.packageSessions).toBe(6);
  });

  it("rejects non-integer and zero prices", () => {
    expect(serviceSchema.safeParse({ ...base, categoryId: 1, pricePkr: "99.5" }).success).toBe(false);
    expect(serviceSchema.safeParse({ ...base, categoryId: 1, pricePkr: "0" }).success).toBe(false);
  });
});

describe("category rules", () => {
  const physio = { allowedEngagements: ["one_time"] as const, allowedPricing: ["per_session", "package"] as const };
  it("explains disallowed combinations", () => {
    expect(categoryProblem(physio, "live_in", "monthly")).toMatch(/arrangement/);
    expect(categoryProblem(physio, "one_time", "hourly")).toMatch(/priced/);
    expect(categoryProblem(physio, "one_time", "package")).toBeNull();
  });
});

describe("eligibility", () => {
  const categories = [
    { id: 1, allowedRoles: ["house_helper"] as const, requiredCredentials: [] },
    { id: 2, allowedRoles: ["nurse"] as const, requiredCredentials: ["nursing_qualification", "nursing_registration"] },
    { id: 3, allowedRoles: ["physiotherapist"] as const, requiredCredentials: ["physio_qualification"] },
  ];

  it("offers nothing before identity verification", () => {
    expect(offerableCategoryIds(categories, { roles: ["house_helper"], identityVerified: false, verifiedCredentialTypes: [] })).toEqual([]);
  });

  it("requires every credential for healthcare categories", () => {
    const nurse = { roles: ["nurse"] as const, identityVerified: true };
    expect(offerableCategoryIds(categories, { ...nurse, roles: [...nurse.roles], verifiedCredentialTypes: ["nursing_qualification"] })).toEqual([]);
    expect(
      offerableCategoryIds(categories, { ...nurse, roles: [...nurse.roles], verifiedCredentialTypes: ["nursing_qualification", "nursing_registration"] }),
    ).toEqual([2]);
  });

  it("limits categories to the provider's roles", () => {
    expect(categoriesForRoles(categories, ["house_helper"]).map((c) => c.id)).toEqual([1]);
    expect(offerableCategoryIds(categories, { roles: ["house_helper"], identityVerified: true, verifiedCredentialTypes: ["physio_qualification"] })).toEqual([1]);
  });
});

describe("formatRate", () => {
  it("labels units", () => {
    expect(formatRate(800, "hourly")).toMatch(/800.*per hour/);
    expect(formatRate(18000, "package", 6)).toMatch(/6/);
  });
});
