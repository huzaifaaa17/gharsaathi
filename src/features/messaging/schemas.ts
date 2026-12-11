import { z } from "zod";
import { MAX_ATTACHMENTS, MAX_MESSAGE_LENGTH, containsCnicNumber, looksLikeIdentityDocument } from "./attachments";

const attachmentRef = z.object({
  path: z.string().min(1).max(200),
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .refine((n) => !looksLikeIdentityDocument(n), "Identity documents (CNIC) cannot be shared in chat."),
});

/** A message to send: text and/or up to 5 files already uploaded to the chat bucket. */
export const sendMessageSchema = z
  .object({
    conversationId: z.uuid(),
    body: z
      .string()
      .max(MAX_MESSAGE_LENGTH, "Messages are at most 4,000 characters.")
      .refine((b) => !containsCnicNumber(b), "For your safety, CNIC numbers cannot be shared in chat."),
    attachments: z.array(attachmentRef).max(MAX_ATTACHMENTS, `Attach at most ${MAX_ATTACHMENTS} files.`),
  })
  .refine((v) => v.body.trim().length > 0 || v.attachments.length > 0, { message: "Write a message.", path: ["body"] });

export type SendMessageInput = z.input<typeof sendMessageSchema>;
