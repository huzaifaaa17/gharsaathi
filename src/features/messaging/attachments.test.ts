import { describe, expect, it } from "vitest";
import {
  MAX_ATTACHMENT_BYTES,
  attachmentProblem,
  chatFilePath,
  cleanFileName,
  containsCnicNumber,
  formatBytes,
  isAllowedMime,
  looksLikeIdentityDocument,
} from "./attachments";

const CONV = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER = "11111111-1111-4111-8111-111111111111";
// Same pattern as private.chat_file_conversation in the database.
const STORAGE_PATH = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9_-]{8,64}\.(jpg|jpeg|png|webp|pdf)$/;

describe("chat attachment rules", () => {
  it("allows only JPEG, PNG, WebP and PDF", () => {
    for (const m of ["image/jpeg", "image/png", "image/webp", "application/pdf"]) expect(isAllowedMime(m)).toBe(true);
    for (const m of ["image/gif", "text/html", "image/svg+xml", "application/zip", ""]) expect(isAllowedMime(m)).toBe(false);
  });

  it("builds paths the storage policy accepts", () => {
    const path = chatFilePath(CONV, USER, "image/jpeg", crypto.randomUUID().replaceAll("-", ""));
    expect(path).toMatch(STORAGE_PATH);
    expect(path.startsWith(`${CONV}/${USER}/`)).toBe(true);
    expect(chatFilePath(CONV, USER, "application/pdf", "../../etc/passwd!!x")).toMatch(STORAGE_PATH);
  });

  it("detects CNIC numbers but not phone numbers", () => {
    expect(containsCnicNumber("my cnic 35202-1234567-1")).toBe(true);
    expect(containsCnicNumber("3520212345671")).toBe(true);
    expect(containsCnicNumber("35202 1234567 1")).toBe(true);
    expect(containsCnicNumber("call 0300-1234567")).toBe(false);
    expect(containsCnicNumber("+92 300 1234567")).toBe(false);
    expect(containsCnicNumber("Rs. 25000 for 4 weeks")).toBe(false);
  });

  it("refuses files named like identity documents", () => {
    for (const n of ["CNIC front.jpg", "my_nic-op.pdf".replace("-", ""), "NADRA card.png", "id card.jpg", "IDCard.jpg", "national-id.pdf", "شناختی کارڈ.jpg", "35202-1234567-1.jpg", "3520212345671.png", "smart_card.webp"]) {
      expect(looksLikeIdentityDocument(n), n).toBe(true);
    }
    for (const n of ["room.jpg", "prescription.pdf", "x-ray report.pdf", "kitchen 2.png", "invoice-0300.pdf"]) {
      expect(looksLikeIdentityDocument(n), n).toBe(false);
    }
  });

  it("explains why a file cannot be attached", () => {
    expect(attachmentProblem({ name: "room.jpg", type: "image/jpeg", size: 1000 })).toBeNull();
    expect(attachmentProblem({ name: "a.gif", type: "image/gif", size: 10 })).toMatch(/only JPEG/);
    expect(attachmentProblem({ name: "big.pdf", type: "application/pdf", size: MAX_ATTACHMENT_BYTES + 1 })).toMatch(/10 MB/);
    expect(attachmentProblem({ name: "empty.png", type: "image/png", size: 0 })).toMatch(/empty/);
    expect(attachmentProblem({ name: "cnic.jpg", type: "image/jpeg", size: 10 })).toMatch(/Identity documents/);
  });

  it("cleans display names and formats sizes", () => {
    expect(cleanFileName("  a/b\\c\u0000.pdf ")).toBe("abc.pdf");
    expect(cleanFileName("   ")).toBe("file");
    expect(cleanFileName("x".repeat(200))).toHaveLength(120);
    expect(formatBytes(500)).toBe("500 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(3 * 1024 * 1024)).toBe("3.0 MB");
  });
});
