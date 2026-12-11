import { describe, expect, it } from "vitest";
import {
  adminPoliceReviewSchema,
  karachiToday,
  policeApplicationSchema,
  policeEvidenceDetailsSchema,
  submitPoliceEvidenceSchema,
} from "./schemas";
import { isPoliceVerified, policeActions, policeView, publicPoliceLabel, REJECTION_REASON_LABELS } from "./status";

const today = "2026-12-11";
const uid = "11111111-1111-4111-8111-111111111111";
const fileId = "22222222-2222-4222-8222-222222222222";

describe("policeView / isPoliceVerified", () => {
  it("no record is not started and not verified", () => {
    expect(policeView(null, today)).toBe("none");
    expect(isPoliceVerified(null, today)).toBe(false);
  });

  it.each(["requested", "pending", "submitted", "rejected"] as const)("%s is never police verified", (status) => {
    expect(isPoliceVerified({ status, expiresOn: null }, today)).toBe(false);
  });

  it("completed without expiry, or expiring today or later, is verified", () => {
    expect(isPoliceVerified({ status: "completed", expiresOn: null }, today)).toBe(true);
    expect(isPoliceVerified({ status: "completed", expiresOn: today }, today)).toBe(true);
  });

  it("completed but past expiry shows as expired and is not verified", () => {
    expect(policeView({ status: "completed", expiresOn: "2026-12-10" }, today)).toBe("expired");
    expect(isPoliceVerified({ status: "completed", expiresOn: "2026-12-10" }, today)).toBe(false);
  });
});

describe("policeActions mirror the database transitions", () => {
  it("cannot submit again while in review or verified", () => {
    expect(policeActions("submitted")).toEqual({ canStart: false, canFileApplication: false, canSubmitEvidence: false });
    expect(policeActions("completed")).toEqual({ canStart: false, canFileApplication: false, canSubmitEvidence: false });
  });
  it("rejected and expired can restart", () => {
    expect(policeActions("rejected").canSubmitEvidence).toBe(true);
    expect(policeActions("expired").canSubmitEvidence).toBe(true);
  });
  it("requested and pending can file or submit", () => {
    expect(policeActions("requested")).toMatchObject({ canFileApplication: true, canSubmitEvidence: true });
    expect(policeActions("pending")).toMatchObject({ canFileApplication: true, canSubmitEvidence: true });
  });
});

describe("customer-facing output", () => {
  it("is only a yes/no label", () => {
    expect(publicPoliceLabel(true)).toBe("Police verified");
    expect(publicPoliceLabel(false)).toBe("Not police verified");
  });
  it("rejection reasons describe the document, not criminal history", () => {
    for (const label of Object.values(REJECTION_REASON_LABELS)) {
      expect(label.toLowerCase()).not.toMatch(/criminal|record|convict|crime|fir\b/);
    }
  });
});

describe("karachiToday", () => {
  it("uses Pakistan time (UTC+5)", () => {
    expect(karachiToday(new Date("2026-12-10T19:30:00Z"))).toBe("2026-12-11");
    expect(karachiToday(new Date("2026-12-10T18:30:00Z"))).toBe("2026-12-10");
  });
});

describe("provider schemas", () => {
  const evidence = { authority: "Police Khidmat Markaz Lahore", district: "Lahore", referenceNumber: "PKM-TEST-001", verifiedOn: "2026-01-05" };

  it("accepts an application and trims it", () => {
    const r = policeApplicationSchema.safeParse({ authority: "  PKM Liberty ", district: "Lahore", applicationReference: "APP-123", appliedOn: "2026-12-01" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.authority).toBe("PKM Liberty");
  });

  it("accepts evidence with no expiry and turns an empty expiry into undefined", () => {
    const r = policeEvidenceDetailsSchema.safeParse({ ...evidence, expiresOn: "" });
    expect(r.success).toBe(true);
    if (r.success) expect(r.data.expiresOn).toBeUndefined();
  });

  it("refuses a future certificate date", () => {
    expect(policeEvidenceDetailsSchema.safeParse({ ...evidence, verifiedOn: "2999-01-01" }).success).toBe(false);
  });

  it("refuses expiry before the certificate date, or already expired", () => {
    expect(policeEvidenceDetailsSchema.safeParse({ ...evidence, expiresOn: "2026-01-01" }).success).toBe(false);
    expect(policeEvidenceDetailsSchema.safeParse({ ...evidence, expiresOn: "2026-02-01" }).success).toBe(false);
  });

  it("requires a document path shaped user-id/file-id.ext", () => {
    expect(submitPoliceEvidenceSchema.safeParse({ ...evidence, documentPath: `${uid}/${fileId}.pdf` }).success).toBe(true);
    expect(submitPoliceEvidenceSchema.safeParse({ ...evidence, documentPath: `../${fileId}.pdf` }).success).toBe(false);
    expect(submitPoliceEvidenceSchema.safeParse({ ...evidence, documentPath: `${uid}/${fileId}.exe` }).success).toBe(false);
  });
});

describe("admin review schema", () => {
  it("completing needs a real confirmation method", () => {
    expect(adminPoliceReviewSchema.safeParse({ providerId: uid, decision: "completed", confirmationMethod: "looked ok" }).success).toBe(false);
    expect(
      adminPoliceReviewSchema.safeParse({
        providerId: uid,
        decision: "completed",
        confirmationMethod: "Checked the reference on the official police verification portal",
      }).success,
    ).toBe(true);
  });

  it("rejecting needs a reason, and 'other' needs a note", () => {
    expect(adminPoliceReviewSchema.safeParse({ providerId: uid, decision: "rejected" }).success).toBe(false);
    expect(adminPoliceReviewSchema.safeParse({ providerId: uid, decision: "rejected", rejectionReason: "other" }).success).toBe(false);
    expect(
      adminPoliceReviewSchema.safeParse({ providerId: uid, decision: "rejected", rejectionReason: "document_unreadable" }).success,
    ).toBe(true);
  });

  it("only completed or rejected are valid decisions", () => {
    expect(adminPoliceReviewSchema.safeParse({ providerId: uid, decision: "submitted" }).success).toBe(false);
  });

  it("refuses a past expiry when completing", () => {
    expect(
      adminPoliceReviewSchema.safeParse({
        providerId: uid,
        decision: "completed",
        confirmationMethod: "Checked on the official portal by phone",
        expiresOn: "2020-01-01",
      }).success,
    ).toBe(false);
  });
});
