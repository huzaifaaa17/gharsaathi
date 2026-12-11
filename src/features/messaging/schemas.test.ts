import { describe, expect, it } from "vitest";
import { sendMessageSchema } from "./schemas";

const conversationId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const file = (name: string) => ({ path: `${conversationId}/u/abcdefgh.jpg`, name });

describe("sendMessageSchema", () => {
  it("accepts text, files, or both", () => {
    expect(sendMessageSchema.safeParse({ conversationId, body: "Salam!", attachments: [] }).success).toBe(true);
    expect(sendMessageSchema.safeParse({ conversationId, body: "", attachments: [file("room.jpg")] }).success).toBe(true);
    expect(sendMessageSchema.safeParse({ conversationId, body: "see photo", attachments: [file("room.jpg")] }).success).toBe(true);
  });

  it("refuses empty messages, too many files and long text", () => {
    expect(sendMessageSchema.safeParse({ conversationId, body: "   ", attachments: [] }).success).toBe(false);
    expect(sendMessageSchema.safeParse({ conversationId, body: "x", attachments: Array(6).fill(file("a.jpg")) }).success).toBe(false);
    expect(sendMessageSchema.safeParse({ conversationId, body: "x".repeat(4001), attachments: [] }).success).toBe(false);
    expect(sendMessageSchema.safeParse({ conversationId: "nope", body: "x", attachments: [] }).success).toBe(false);
  });

  it("refuses CNIC numbers and CNIC-named files", () => {
    const r = sendMessageSchema.safeParse({ conversationId, body: "35202-1234567-1", attachments: [] });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.message).toMatch(/CNIC numbers/);
    expect(sendMessageSchema.safeParse({ conversationId, body: "", attachments: [file("CNIC back.jpg")] }).success).toBe(false);
  });
});
