"use client";

import { useEffect, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { UserAvatar } from "@/components/shared/user-avatar";
import { AccountStatusBadge } from "@/components/shared/account-status-badge";
import { createClient } from "@/lib/supabase/client";
import { formatKarachi } from "@/lib/i18n/format";
import { cn } from "@/lib/utils";
import type { ConversationSummary } from "../queries";

/**
 * Conversation list that refreshes itself when a message arrives or a chat is
 * read (Supabase Realtime under RLS: only the user's own conversations).
 */
export function ConversationList({ userId, conversations }: { userId: string; conversations: readonly ConversationSummary[] }) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(() => router.refresh(), 300);
    };
    const channel = supabase
      .channel(`conversation-list:${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "conversations" }, refresh)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, refresh)
      .subscribe();
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [supabase, router, userId]);

  return (
    <ul className="flex flex-col divide-y rounded-xl border">
      {conversations.map((c) => (
        <li key={c.id}>
          <Link
            href={`/messages/${c.id}`}
            className="flex items-center gap-3 p-4 transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <UserAvatar name={c.counterpartName} url={c.counterpartAvatarUrl} size="sm" />
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="flex items-baseline justify-between gap-2">
                <span className="flex min-w-0 items-center gap-2">
                  <span className={cn("truncate", c.unread ? "font-semibold" : "font-medium")}>{c.counterpartName}</span>
                  <AccountStatusBadge status={c.counterpartStatus} className="shrink-0" />
                </span>
                {c.lastMessageAt && (
                  <time dateTime={c.lastMessageAt} className="shrink-0 text-xs text-muted-foreground">
                    {formatKarachi(c.lastMessageAt, "d MMM, h:mm a")}
                  </time>
                )}
              </div>
              <span className={cn("truncate text-sm", c.unread ? "text-foreground" : "text-muted-foreground")}>
                {c.lastMessagePreview ? `${c.lastMessageIsMine ? "You: " : ""}${c.lastMessagePreview}` : "No messages yet"}
              </span>
            </div>
            {c.unread > 0 && (
              <span className="rounded-full bg-primary px-2 py-0.5 text-xs text-primary-foreground">
                {c.unread}
                <span className="sr-only"> unread</span>
              </span>
            )}
          </Link>
        </li>
      ))}
    </ul>
  );
}
