/**
 * Chat attachment rules, shared by the browser (instant feedback) and the
 * server. The database (public.send_message + storage policies) enforces the
 * same rules, so these checks are a convenience, not the security boundary.
 */

export const CHAT_BUCKET = "chat-attachments";
export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_MESSAGE_LENGTH = 4000;

export const ATTACHMENT_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
} as const;
export type AttachmentMime = keyof typeof ATTACHMENT_TYPES;

export const ATTACHMENT_ACCEPT = Object.keys(ATTACHMENT_TYPES).join(",");

export function isAllowedMime(mime: string): mime is AttachmentMime {
  return Object.hasOwn(ATTACHMENT_TYPES, mime);
}

export const isImage = (mime: string) => mime.startsWith("image/");

/** A CNIC-format number (12345-1234567-1, with or without separators). Mirrors private.contains_cnic_number. */
export function containsCnicNumber(text: string): boolean {
  return /(^|[^0-9])[0-9]{5}[- ]?[0-9]{7}[- ]?[0-9]([^0-9]|$)/.test(text);
}

/** File names that look like identity documents. Mirrors private.looks_like_identity_document. */
export function looksLikeIdentityDocument(fileName: string): boolean {
  const name = fileName.toLowerCase();
  return (
    /(cnic|nicop|nadra|smart[ _.-]?card|national[ _.-]?id|identity[ _.-]?card|id[ _.-]?card|شناختی)/.test(name) ||
    containsCnicNumber(fileName) ||
    /^[0-9]{13}$/.test(fileName.replace(/[^0-9]/g, ""))
  );
}

/** Storage path: {conversation}/{uploader}/{random}.{ext} (the only shape storage RLS accepts). */
export function chatFilePath(conversationId: string, userId: string, mime: AttachmentMime, random: string): string {
  return `${conversationId}/${userId}/${random.replace(/[^A-Za-z0-9_-]/g, "").slice(0, 64)}.${ATTACHMENT_TYPES[mime]}`;
}

/** Keeps a readable, safe display name (1–120 chars). */
export function cleanFileName(name: string): string {
  const cleaned = name.replace(/[\u0000-\u001f\u007f/\\]/g, "").replace(/\s+/g, " ").trim();
  return (cleaned || "file").slice(0, 120);
}

/** Returns an error message, or null when the file may be attached. */
export function attachmentProblem(file: { name: string; type: string; size: number }): string | null {
  if (!isAllowedMime(file.type)) return `${file.name}: only JPEG, PNG, WebP images and PDF documents can be attached.`;
  if (file.size <= 0) return `${file.name} is empty.`;
  if (file.size > MAX_ATTACHMENT_BYTES) return `${file.name} is larger than 10 MB.`;
  if (looksLikeIdentityDocument(file.name)) return "Identity documents (CNIC) cannot be shared in chat.";
  return null;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
