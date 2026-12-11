import { describe, expect, it } from "vitest";
import {
  adminCredentialReviewSchema,
  credentialDetailsSchema,
  credentialRole,
  submitCredentialSchema,
} from "./schemas";

const uid = "11111111-1111-4111-8111-111111111111";
const doc = (n: number) => `${uid}/2222222${n}-2222-4222-8222-222222222222.pdf`;
const degree = {
  credentialType: "nursing_degree" as const,
  title: "BSc Nursing (dummy)",
  institution: "Dummy College of Nursing",
  qualificationLevel: "bachelors" as const,
  issuedOn: "2018-06-30",
  specialties: ["elderly-care"],
  experienceYears: "4",
};
const registration = {
  credentialType: "nursing_registration" as const,
  title: "Registered Nurse (dummy)",
  issuingBody: "PNMC",
  registrationNumber: "DUMMY-RN-1",
};

describe("credentialRole", () => {
  it("maps types to the healthcare role", () => {
    expect(credentialRole("nursing_degree")).toBe("nurse");
    expect(credentialRole("physiotherapy_registration")).toBe("physiotherapist");
    expect(credentialRole("experience_reference")).toBeNull();
  });
});

describe("qualification details", () => {
  it("accepts a complete qualification and coerces years", () => {
    const r = credentialDetailsSchema.safeParse(degree);
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.experienceYears).toBe(4);
  });

  it("an empty experience field is not turned into 0", () => {
    const r = credentialDetailsSchema.safeParse({ ...degree, experienceYears: "" });
    expect(r.success && r.data.experienceYears).toBeUndefined();
  });

  it.each([
    ["institution", { institution: "" }],
    ["qualificationLevel", { qualificationLevel: "" }],
    ["issuedOn", { issuedOn: "" }],
  ])("a qualification needs %s", (field, patch) => {
    const r = credentialDetailsSchema.safeParse({ ...degree, ...patch });
    expect(r.success).toBe(false);
    if (!r.success) expect(r.error.flatten().fieldErrors).toHaveProperty(field);
  });

  it("specialties only go with a qualification", () => {
    expect(credentialDetailsSchema.safeParse({ ...registration, specialties: ["elderly-care"] }).success).toBe(false);
  });

  it("refuses duplicate specialties", () => {
    expect(credentialDetailsSchema.safeParse({ ...degree, specialties: ["elderly-care", "elderly-care"] }).success).toBe(false);
  });

  it("refuses an expired credential and a future completion date", () => {
    expect(credentialDetailsSchema.safeParse({ ...degree, expiresOn: "2019-01-01" }).success).toBe(false);
    expect(credentialDetailsSchema.safeParse({ ...degree, issuedOn: "2999-01-01" }).success).toBe(false);
  });
});

describe("registration details", () => {
  it("accepts a registration typed as printed", () => {
    expect(credentialDetailsSchema.safeParse(registration).success).toBe(true);
    expect(credentialDetailsSchema.safeParse({ ...registration, registrationNumber: "RN/12.34-B" }).success).toBe(true);
  });
  it("requires a plausible number and the council", () => {
    expect(credentialDetailsSchema.safeParse({ ...registration, registrationNumber: "" }).success).toBe(false);
    expect(credentialDetailsSchema.safeParse({ ...registration, registrationNumber: "<script>" }).success).toBe(false);
    expect(credentialDetailsSchema.safeParse({ ...registration, issuingBody: "" }).success).toBe(false);
  });
});

describe("submission", () => {
  it("needs the main certificate", () => {
    expect(submitCredentialSchema.safeParse(degree).success).toBe(false);
    expect(submitCredentialSchema.safeParse({ ...degree, documentPath: doc(1) }).success).toBe(true);
  });
  it("allows up to 4 different supporting documents", () => {
    expect(submitCredentialSchema.safeParse({ ...degree, documentPath: doc(1), supportingDocumentPaths: [doc(2), doc(3)] }).success).toBe(true);
    expect(
      submitCredentialSchema.safeParse({ ...degree, documentPath: doc(1), supportingDocumentPaths: [doc(2), doc(3), doc(4), doc(5), doc(6)] }).success,
    ).toBe(false);
    expect(submitCredentialSchema.safeParse({ ...degree, documentPath: doc(1), supportingDocumentPaths: [doc(1)] }).success).toBe(false);
  });
  it("rejects path traversal and other extensions", () => {
    expect(submitCredentialSchema.safeParse({ ...degree, documentPath: "../x.pdf" }).success).toBe(false);
    expect(submitCredentialSchema.safeParse({ ...degree, documentPath: `${uid}/22222221-2222-4222-8222-222222222222.exe` }).success).toBe(false);
  });
});

describe("admin review", () => {
  const base = { credentialId: uid };
  it("approving a registration needs a recorded check", () => {
    expect(adminCredentialReviewSchema.safeParse({ ...base, credentialType: "nursing_registration", decision: "verified" }).success).toBe(false);
    expect(
      adminCredentialReviewSchema.safeParse({
        ...base,
        credentialType: "nursing_registration",
        decision: "verified",
        verificationMethod: "Found on the council online register",
      }).success,
    ).toBe(true);
  });
  it("approving a qualification does not need a method", () => {
    expect(adminCredentialReviewSchema.safeParse({ ...base, credentialType: "nursing_degree", decision: "verified" }).success).toBe(true);
  });
  it("returning a credential needs a note", () => {
    expect(adminCredentialReviewSchema.safeParse({ ...base, credentialType: "nursing_degree", decision: "rejected" }).success).toBe(false);
    expect(
      adminCredentialReviewSchema.safeParse({ ...base, credentialType: "nursing_degree", decision: "resubmission_required", note: "Blurred scan" }).success,
    ).toBe(true);
  });
});
