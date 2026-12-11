"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import { dbFailure, failure, type ActionResult } from "@/lib/action-result";
import { sendMessageSchema, type SendMessageInput } from "./schemas";
import { MESSAGE_PAGE_SIZE, MESSAGE_SELECT, toChatMessage, type ChatMessage } from "./queries";

/**
 * Opens (or reuses) a conversation. The database allows it only between a
 * customer and a public provider, or between the two sides of a booking.
 * (Messaging does not need identity verification; booking does.)
 */
export async function startConversationAction(otherUserId: string): Promise<ActionResult> {
  await requireUser();
  if (!z.string().uuid().safeParse(otherUserId).success) return failure("Invalid user.");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_conversation", { p_other_user_id: otherUserId });
  if (error) {
    return dbFailure(error, {
      "42501": "You cannot message this person.",
    });
  }
  redirect(`/messages/${data}`);
}


/**
 * Sends a message (and optional files already uploaded to the chat bucket).
 * The database checks participation, ownership of each file, type, size and
 * the CNIC rules again, and writes message + attachments in one transaction.
 */
export async function sendMessageAction(input: SendMessageInput): Promise<ActionResult<ChatMessage>> {
  await requireUser();
  const parsed = sendMessageSchema.safeParse(input);
  if (!parsed.success) return failure(parsed.error.issues[0]?.message ?? "Invalid message.");
  const { conversationId, body, attachments } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("send_message", {
    p_conversation_id: conversationId,
    p_body: body,
    p_attachments: attachments,
  });
  if (error || !data) {
    return dbFailure(error ?? { message: "Could not send" }, {
      "42501": "You cannot send messages in this conversation.",
      "23505": "That file was already sent.",
    });
  }
  const { data: row } = await supabase.from("messages").select(MESSAGE_SELECT).eq("id", data.id).single();
  return { ok: true, data: row ? toChatMessage(row) : { id: data.id, senderId: data.sender_id, body: data.body, createdAt: data.created_at, attachments: [] } };
}

/** Older history, page by page (RLS: participants only). */
export async function loadOlderMessagesAction(
  conversationId: string,
  beforeId: number,
): Promise<ActionResult<{ messages: ChatMessage[]; hasMore: boolean }>> {
  await requireUser();
  if (!z.string().uuid().safeParse(conversationId).success || !Number.isSafeInteger(beforeId)) return failure("Invalid request.");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("messages")
    .select(MESSAGE_SELECT)
    .eq("conversation_id", conversationId)
    .lt("id", beforeId)
    .order("id", { ascending: false })
    .limit(MESSAGE_PAGE_SIZE + 1);
  if (error) return dbFailure(error);
  const rows = data ?? [];
  return { ok: true, data: { messages: rows.slice(0, MESSAGE_PAGE_SIZE).reverse().map(toChatMessage), hasMore: rows.length > MESSAGE_PAGE_SIZE } };
}

export async function markConversationReadAction(conversationId: string): Promise<ActionResult> {
  await requireUser();
  if (!z.string().uuid().safeParse(conversationId).success) return failure("Invalid conversation.");
  const supabase = await createClient();
  const { error } = await supabase.rpc("mark_conversation_read", { p_conversation_id: conversationId });
  if (error) return dbFailure(error);
  return { ok: true };
}
