"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { usePathname, useRouter } from "next/navigation";
import { toast } from "sonner";
import { MessageCircle } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";

type NotificationRow = { id: number; type: string; title: string; body: string | null; link: string | null; read_at: string | null; data: { conversation_id?: string } | null };

/**
 * "Messages" link with a live unread badge, plus a toast when a new message
 * arrives while the user is elsewhere in the app. Everything comes through
 * Supabase Realtime under RLS (only the user's own conversations and
 * notifications), so nothing is fetched on the server for every page.
 */
export function MessagesNavLink({ userId, className }: { userId: string; className?: string }) {
  const supabase = useMemo(() => createClient(), []);
  const pathname = usePathname();
  const router = useRouter();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const { data } = await supabase.rpc("get_unread_counts");
        setUnread((data ?? []).reduce((n, r) => n + r.unread, 0));
      }, 250);
    };
    refresh();
    const channel = supabase
      .channel(`nav-unread:${userId}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages" }, refresh)
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "conversations" }, refresh)
      .subscribe();
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [supabase, userId]);

  useEffect(() => {
    const channel = supabase
      .channel(`nav-notify:${userId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` },
        (payload) => {
          const n = payload.new as NotificationRow;
          if (!n || n.type !== "message.new" || n.read_at) return;
          // Already looking at that conversation: the thread marks it read.
          if (n.link && window.location.pathname.endsWith(n.link)) return;
          toast(n.title, {
            id: `message-${n.data?.conversation_id ?? n.id}`,
            description: n.body ?? undefined,
            action: n.link ? { label: "Open", onClick: () => router.push(n.link!) } : undefined,
          });
        },
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [supabase, userId, router]);

  const active = pathname?.includes("/messages");
  return (
    <Link href="/messages" aria-current={active ? "page" : undefined} className={cn(buttonVariants({ variant: "ghost" }), "relative px-2 text-base md:px-3", className)}>
      {/* Icon only on phones (the header is narrow); the name is always there for screen readers. */}
      <MessageCircle aria-hidden className="size-6 md:hidden" />
      <span className="sr-only md:not-sr-only">Messages</span>
      {unread > 0 && (
        <span className="ms-1 rounded-full bg-primary px-1.5 py-0.5 text-xs leading-none text-primary-foreground">
          {unread > 99 ? "99+" : unread}
          <span className="sr-only"> unread</span>
        </span>
      )}
    </Link>
  );
}
