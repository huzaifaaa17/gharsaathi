import "server-only";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import type { NotificationFilter } from "./format";

export type AppNotification = {
  id: number;
  type: string;
  title: string;
  body: string | null;
  link: string | null;
  readAt: string | null;
  createdAt: string;
};

export const NOTIFICATIONS_PAGE_SIZE = 30;

/** The signed-in user's notifications, newest first (RLS: owner only). */
export async function getNotifications(filter: NotificationFilter, page = 1): Promise<{ items: AppNotification[]; hasMore: boolean }> {
  const user = await requireUser();
  const supabase = await createClient();
  const from = (Math.max(1, page) - 1) * NOTIFICATIONS_PAGE_SIZE;
  let q = supabase
    .from("notifications")
    .select("id, type, title, body, link, read_at, created_at")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(from, from + NOTIFICATIONS_PAGE_SIZE);
  if (filter === "unread") q = q.is("read_at", null);
  const { data } = await q;
  const rows = data ?? [];
  return {
    hasMore: rows.length > NOTIFICATIONS_PAGE_SIZE,
    items: rows.slice(0, NOTIFICATIONS_PAGE_SIZE).map((n) => ({
      id: n.id,
      type: n.type,
      title: n.title,
      body: n.body,
      link: n.link,
      readAt: n.read_at,
      createdAt: n.created_at,
    })),
  };
}
