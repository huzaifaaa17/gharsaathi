import { describe, expect, it } from "vitest";
import { computeOnboarding, credentialStepState, identityStepState, type CredentialSummary } from "./status";
import { dashboardPathFor } from "@/lib/auth/redirects";

const today = "2026-12-10";
const cred = (type: CredentialSummary["type"], status: CredentialSummary["status"], expiresOn: string | null = null) => ({
  type,
  status,
  expiresOn,
});

describe("identity step", () => {
  it.each([
    ["not_submitted", "todo"],
    ["pending", "in_review"],
    ["verified", "done"],
    ["rejected", "action_needed"],
    ["resubmission_required", "action_needed"],
  ] as const)("%s → %s", (status, state) => {
    expect(identityStepState(status)).toBe(state);
  });
});

describe("credential step", () => {
  const nursing = ["nursing_registration"] as const;
  it("is todo with nothing submitted", () => expect(credentialStepState(nursing, [], today)).toBe("todo"));
  it("ignores unrelated credentials", () =>
    expect(credentialStepState(nursing, [cred("nursing_degree", "verified")], today)).toBe("todo"));
  it("is in review when pending", () =>
    expect(credentialStepState(nursing, [cred("nursing_registration", "pending")], today)).toBe("in_review"));
  it("is done when verified and current", () =>
    expect(credentialStepState(nursing, [cred("nursing_registration", "verified", "2027-01-01")], today)).toBe("done"));
  it("needs action when the verified one expired", () =>
    expect(credentialStepState(nursing, [cred("nursing_registration", "verified", "2026-12-09")], today)).toBe("action_needed"));
  it("needs action when rejected", () =>
    expect(credentialStepState(nursing, [cred("nursing_registration", "rejected")], today)).toBe("action_needed"));
  it("physiotherapy needs the qualification; a registration alone is not enough", () => {
    const physio = ["physiotherapy_degree"] as const;
    expect(credentialStepState(physio, [cred("physiotherapy_registration", "verified")], today)).toBe("todo");
    expect(credentialStepState(physio, [cred("physiotherapy_degree", "verified")], today)).toBe("done");
  });
  it("nursing needs BOTH the qualification and the registration", () => {
    const both = ["nursing_degree", "nursing_registration"] as const;
    expect(credentialStepState(both, [cred("nursing_registration", "verified")], today)).toBe("todo");
    expect(credentialStepState(both, [cred("nursing_registration", "verified"), cred("nursing_degree", "pending")], today)).toBe("in_review");
    expect(credentialStepState(both, [cred("nursing_registration", "verified"), cred("nursing_degree", "rejected")], today)).toBe("action_needed");
    expect(credentialStepState(both, [cred("nursing_registration", "verified"), cred("nursing_degree", "verified")], today)).toBe("done");
  });
  it("a later resubmission in review wins over an older rejection of the same type", () => {
    const both = ["nursing_degree", "nursing_registration"] as const;
    expect(
      credentialStepState(both, [cred("nursing_degree", "rejected"), cred("nursing_degree", "pending"), cred("nursing_registration", "pending")], today),
    ).toBe("in_review");
  });
});

describe("computeOnboarding per registration role", () => {
  it("customer: only CNIC identity", () => {
    const o = computeOnboarding({ roles: ["customer"], identityStatus: "not_submitted", credentials: [], today });
    expect(o.steps.map((s) => s.key)).toEqual(["identity"]);
    expect(o.complete).toBe(false);
    expect(o.nextHref).toBe("/account/verification");
  });

  it("house helper: CNIC identity plus an optional police step that never blocks", () => {
    const o = computeOnboarding({ roles: ["house_helper"], identityStatus: "pending", credentials: [], today });
    expect(o.steps.map((s) => s.key)).toEqual(["identity", "police"]);
    expect(o.steps[1]).toMatchObject({ state: "todo", optional: true, href: "/account/police" });
    expect(o.complete).toBe(true);
    expect(o.nextHref).toBeNull();
  });

  it("police step reflects the record, and a rejection still does not block", () => {
    const base = { roles: ["house_helper"] as const, identityStatus: "verified" as const, credentials: [], today };
    const state = (police: { status: "requested" | "pending" | "submitted" | "completed" | "rejected"; expiresOn: string | null }) =>
      computeOnboarding({ ...base, police }).steps.find((s) => s.key === "police")?.state;
    expect(state({ status: "requested", expiresOn: null })).toBe("action_needed");
    expect(state({ status: "pending", expiresOn: null })).toBe("in_review");
    expect(state({ status: "submitted", expiresOn: null })).toBe("in_review");
    expect(state({ status: "completed", expiresOn: null })).toBe("done");
    expect(state({ status: "completed", expiresOn: "2020-01-01" })).toBe("action_needed");
    expect(computeOnboarding({ ...base, police: { status: "rejected", expiresOn: null } }).complete).toBe(true);
  });

  it("nurse sees the police step only once a record exists", () => {
    const without = computeOnboarding({ roles: ["nurse"], identityStatus: "verified", credentials: [], today });
    expect(without.steps.map((s) => s.key)).not.toContain("police");
    const withRecord = computeOnboarding({
      roles: ["nurse"],
      identityStatus: "verified",
      credentials: [],
      police: { status: "requested", expiresOn: null },
      today,
    });
    expect(withRecord.steps.map((s) => s.key)).toContain("police");
  });

  it("customers never get a police step", () => {
    const o = computeOnboarding({ roles: ["customer"], identityStatus: "verified", credentials: [], police: null, today });
    expect(o.steps.map((s) => s.key)).toEqual(["identity"]);
  });

  it("nurse: identity AND nursing registration", () => {
    const o = computeOnboarding({ roles: ["nurse"], identityStatus: "pending", credentials: [], today });
    expect(o.steps.map((s) => s.key)).toEqual(["identity", "credentials:nurse"]);
    expect(o.complete).toBe(false);
    expect(o.nextHref).toBe("/account/credentials");
  });

  it("physiotherapist: identity AND physiotherapy qualification", () => {
    const o = computeOnboarding({
      roles: ["physiotherapist"],
      identityStatus: "verified",
      credentials: [cred("physiotherapy_degree", "pending")],
      today,
    });
    expect(o.steps.map((s) => s.key)).toEqual(["identity", "credentials:physiotherapist"]);
    expect(o.steps[1].state).toBe("in_review");
    expect(o.complete).toBe(true);
  });

  it("a nurse's degree alone is not enough (registration is also required)", () => {
    const o = computeOnboarding({
      roles: ["nurse"],
      identityStatus: "verified",
      credentials: [cred("nursing_degree", "verified")],
      today,
    });
    expect(o.complete).toBe(false);
  });

  it("customer + nurse: one identity step plus nursing credentials", () => {
    const o = computeOnboarding({ roles: ["customer", "nurse"], identityStatus: "verified", credentials: [], today });
    expect(o.steps.map((s) => s.key)).toEqual(["identity", "credentials:nurse"]);
  });

  it("a rejected identity blocks the dashboards", () => {
    const o = computeOnboarding({ roles: ["customer"], identityStatus: "rejected", credentials: [], today });
    expect(o.complete).toBe(false);
  });

  it("admin-only accounts have no onboarding", () => {
    const o = computeOnboarding({ roles: ["admin"], identityStatus: "not_submitted", credentials: [], today });
    expect(o).toEqual({ steps: [], complete: true, nextHref: null });
  });
});

describe("dashboardPathFor", () => {
  it("sends unfinished onboarding to /onboarding", () => {
    expect(dashboardPathFor(["customer"], false)).toBe("/onboarding");
    expect(dashboardPathFor(["nurse"], false)).toBe("/onboarding");
  });
  it.each([
    [["customer"], "/customer"],
    [["house_helper"], "/provider"],
    [["nurse"], "/provider"],
    [["physiotherapist"], "/provider"],
    [["nurse", "physiotherapist"], "/provider"],
    [["admin"], "/admin"],
  ] as const)("%j → %s", (roles, path) => {
    expect(dashboardPathFor(roles, true)).toBe(path);
  });
  it("lets multi-dashboard users choose", () => {
    expect(dashboardPathFor(["customer", "house_helper"], true)).toBe("/dashboard");
  });
  it("admins are never forced through onboarding", () => {
    expect(dashboardPathFor(["admin"], false)).toBe("/admin");
  });
  it("an account with no roles goes to role selection", () => {
    expect(dashboardPathFor([], true)).toBe("/account");
  });
});
