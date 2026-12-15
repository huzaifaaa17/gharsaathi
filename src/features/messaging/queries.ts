import "server-only";
import { createClient } from "@/lib/supabase/server";
import { avatarUrl } from "@/lib/supabase/public";
import { requireUser } from "@/lib/auth/session";
import { ACCOUNT_STATUS_COLUMNS, accountStatus, type AccountStatus } from "@/lib/account-status";

export type ConversationSummary = {
  id: string;
  counterpartId: string;
  counterpartName: string;
  counterpartAvatarUrl: string | null;
  /** "suspended" / "deleted" are shown next to the name. */
  counterpartStatus: AccountStatus;
  /** Whether I am the customer in this conversation. */
  iAmCustomer: boolean;
  lastMessageAt: string | null;
  lastMessagePreview: string | null;
  lastMessageIsMine: boolean;
  unread: number;
};

export type ChatAttachment = { id: number; path: string; name: string; mime: string; size: number };
export type ChatMessage = { id: number; senderId: string; body: string; createdAt: string; attachments: ChatAttachment[] };

export const MESSAGE_PAGE_SIZE = 50;

/** Columns for a message with its attachments (RLS: participants only). */
export const MESSAGE_SELECT =
  "id, sender_id, body, created_at, attachment_count, message_attachments(id, storage_path, file_name, mime_type, size_bytes)";

type MessageRow = {
  id: number;
  sender_id: string;
  body: string;
  created_at: string;
  message_attachments: { id: number; storage_path: string; file_name: string; mime_type: string; size_bytes: number }[] | null;
};

export function toChatMessage(m: MessageRow): ChatMessage {
  return {
    id: m.id,
    senderId: m.sender_id,
    body: m.body,
    createdAt: m.created_at,
    attachments: (m.message_attachments ?? [])
      .map((a) => ({ id: a.id, path: a.storage_path, name: a.file_name, mime: a.mime_type, size: a.size_bytes }))
      .sort((a, b) => a.id - b.id),
  };
}

/** Conversations the user takes part in (RLS: participants only). */
export async function listConversations(): Promise<ConversationSummary[]> {
  const user = await requireUser();
  const supabase = await createClient();
  const [{ data: rows }, { data: unread }] = await Promise.all([
    supabase
      .from("conversations")
      .select("id, customer_id, provider_id, last_message_at, last_message_preview, last_message_sender_id, created_at")
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .limit(100),
    supabase.rpc("get_unread_counts"),
  ]);
  const list = rows ?? [];
  const other = list.map((c) => (c.customer_id === user.id ? c.provider_id : c.customer_id));
  const { data: profiles } = other.length
    ? await supabase.from("profiles").select(`id, display_name, avatar_path, ${ACCOUNT_STATUS_COLUMNS}`).in("id", [...new Set(other)])
    : { data: [] };
  const names = new Map((profiles ?? []).map((p) => [p.id, p]));
  const unreadBy = new Map((unread ?? []).map((u) => [u.conversation_id, u.unread]));
  return list.map((c, i) => {
    const p = names.get(other[i]!);
    return {
      id: c.id,
      counterpartId: other[i]!,
      counterpartName: p?.display_name ?? "GharSaathi user",
      counterpartAvatarUrl: avatarUrl(p?.avatar_path),
      counterpartStatus: accountStatus(p),
      iAmCustomer: c.customer_id === user.id,
      lastMessageAt: c.last_message_at,
      lastMessagePreview: c.last_message_preview,
      lastMessageIsMine: c.last_message_sender_id === user.id,
      unread: unreadBy.get(c.id) ?? 0,
    };
  });
}

export async function totalUnread(): Promise<number> {
  await requireUser();
  const supabase = await createClient();
  const { data } = await supabase.rpc("get_unread_counts");
  return (data ?? []).reduce((n, r) => n + r.unread, 0);
}

export type ConversationView = {
  conversation: ConversationSummary;
  messages: ChatMessage[];
  /** When the other person last read the chat (read receipts for my messages). */
  counterpartLastReadAt: string | null;
  hasMore: boolean;
};

/** One conversation with its latest messages, or null if not a participant. */
export async function getConversation(id: string): Promise<ConversationView | null> {
  const user = await requireUser();
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const supabase = await createClient();
  const { data: c } = await supabase
    .from("conversations")
    .select("id, customer_id, provider_id, last_message_at, last_message_preview, last_message_sender_id, customer_last_read_at, provider_last_read_at")
    .eq("id", id)
    .maybeSingle();
  if (!c) return null;
  const iAmCustomer = c.customer_id === user.id;
  const otherId = iAmCustomer ? c.provider_id : c.customer_id;
  const [{ data: p }, { data: msgs }] = await Promise.all([
    supabase.from("profiles").select(`display_name, avatar_path, ${ACCOUNT_STATUS_COLUMNS}`).eq("id", otherId).maybeSingle(),
    supabase
      .from("messages")
      .select(MESSAGE_SELECT)
      .eq("conversation_id", id)
      .order("id", { ascending: false })
      .limit(MESSAGE_PAGE_SIZE + 1),
  ]);
  const rows = (msgs ?? []) as MessageRow[];
  return {
    conversation: {
      id: c.id,
      counterpartId: otherId,
      counterpartName: p?.display_name ?? "GharSaathi user",
      counterpartAvatarUrl: avatarUrl(p?.avatar_path),
      counterpartStatus: accountStatus(p),
      iAmCustomer,
      lastMessageAt: c.last_message_at,
      lastMessagePreview: c.last_message_preview,
      lastMessageIsMine: c.last_message_sender_id === user.id,
      unread: 0,
    },
    messages: rows.slice(0, MESSAGE_PAGE_SIZE).reverse().map(toChatMessage),
    counterpartLastReadAt: iAmCustomer ? c.provider_last_read_at : c.customer_last_read_at,
    hasMore: rows.length > MESSAGE_PAGE_SIZE,
  };
}
