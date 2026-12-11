import { describe, expect, it } from "vitest";
import { maskCnic, normalizeCnic } from "./cnic";
import { identityDetailsSchema, reviewSchema, submitIdentitySchema, validateDocumentFile } from "./schemas";
import { canSubmit } from "./status";

const UID = "11111111-1111-4111-8111-111111111111";
const FILE_ID = "22222222-2222-4222-8222-222222222222";

describe("CNIC helpers", () => {
  it.each([
    ["3520212345671", "35202-1234567-1"],
    ["35202-1234567-1", "35202-1234567-1"],
    [" 35202 1234567 1 ", "35202-1234567-1"],
  ])("normalises %s", (input, expected) => expect(normalizeCnic(input)).toBe(expected));

  it.each(["", "35202-123456-1", "352021234567123", "abcde-1234567-1"])("rejects %s", (input) =>
    expect(normalizeCnic(input)).toBeNull(),
  );

  it("masks the middle seven digits", () => {
    expect(maskCnic("35202-1234567-1")).toBe("35202-*******-1");
    expect(maskCnic("garbage")).not.toContain("garbage");
  });
});

describe("identity schemas", () => {
  const details = {
    fullLegalName: "Ayesha Khan",
    cnicNumber: "3520212345671",
    cityId: "1",
    areaName: "  Johar   Town ",
    addressLine: "House 12, Street 4",
    landmark: "",
    consent: true,
  };

  it("accepts valid details and normalises the CNIC", () => {
    const r = identityDetailsSchema.parse(details);
    expect(r.cnicNumber).toBe("35202-1234567-1");
    expect(r.areaName).toBe("Johar Town");
  });

  it("requires explicit consent", () => {
    expect(identityDetailsSchema.safeParse({ ...details, consent: false }).success).toBe(false);
  });

  it("requires a city and area", () => {
    expect(identityDetailsSchema.safeParse({ ...details, areaName: " x " }).success).toBe(false);
    expect(identityDetailsSchema.safeParse({ ...details, areaName: "a".repeat(81) }).success).toBe(false);
  });

  it("only accepts document paths in the {uuid}/{uuid}.{ext} shape", () => {
    const ok = `${UID}/${FILE_ID}.jpg`;
    const base = { ...details, cnicFrontPath: ok, cnicBackPath: ok, photoPath: ok };
    expect(submitIdentitySchema.safeParse(base).success).toBe(true);
    for (const bad of ["../etc/passwd", `${UID}/../x.jpg`, `${UID}/${FILE_ID}.exe`, "x.jpg"]) {
      expect(submitIdentitySchema.safeParse({ ...base, cnicFrontPath: bad }).success).toBe(false);
    }
  });

  it("requires a reason for anything other than approval", () => {
    expect(reviewSchema.safeParse({ userId: UID, decision: "verified" }).success).toBe(true);
    expect(reviewSchema.safeParse({ userId: UID, decision: "rejected", note: "" }).success).toBe(false);
    expect(reviewSchema.safeParse({ userId: UID, decision: "rejected", note: "Blurry image" }).success).toBe(false);
    expect(reviewSchema.safeParse({ userId: UID, decision: "rejected", note: "Blurry image", reason: "document_unreadable" }).success).toBe(true);
    expect(reviewSchema.safeParse({ userId: UID, decision: "rejected", note: "Blurry image", reason: "criminal" }).success).toBe(false);
  });
});

describe("validateDocumentFile", () => {
  const file = (type: string, size: number) => new File([new Uint8Array(size)], "f", { type });

  it("accepts images and PDFs for CNIC sides", () => {
    expect(validateDocumentFile(file("application/pdf", 1000), "cnicFront")).toBeNull();
  });
  it("rejects PDFs for the photograph", () => {
    expect(validateDocumentFile(file("application/pdf", 1000), "photo")).not.toBeNull();
  });
  it("rejects files over 5 MB and empty files", () => {
    expect(validateDocumentFile(file("image/jpeg", 5 * 1024 * 1024 + 1), "cnicBack")).toMatch(/5 MB/);
    expect(validateDocumentFile(file("image/jpeg", 0), "cnicBack")).toMatch(/empty/);
  });
});

describe("canSubmit", () => {
  it("blocks resubmission while pending or verified", () => {
    expect(canSubmit("pending")).toBe(false);
    expect(canSubmit("verified")).toBe(false);
    expect(canSubmit("rejected")).toBe(true);
    expect(canSubmit("not_submitted")).toBe(true);
  });
});
