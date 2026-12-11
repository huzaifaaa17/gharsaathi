"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bell } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";
import { badgeCount, safeNotificationLink, shouldToast } from "../format";

type Row = { id: number; type: string; title: string; body: string | null; link: string | null; read_at: string | null };

/**
 * Header bell with a live unread count. Supabase Realtime delivers only the
 * signed-in user's own notification rows (RLS), so the count and the toasts
 * never include anyone else's data. Message toasts are left to the Messages
 * link, which knows whether that chat is already open.
 */
export function NotificationBell({ userId, className }: { userId: string; className?: string }) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = () => {
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const { count } = await supabase
          .from("notifications")
          .select("id", { count: "exact", head: true })
          .eq("user_id", userId)
          .is("read_at", null);
        setUnread(count ?? 0);
      }, 250);
    };
    refresh();
    const channel = supabase
      .channel(`bell:${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "notifications", filter: `user_id=eq.${userId}` }, (payload) => {
        refresh();
        if (payload.eventType !== "INSERT") return;
        const n = payload.new as Row;
        if (!n || n.read_at || !shouldToast(n.type)) return;
        const link = safeNotificationLink(n.link);
        toast(n.title, {
          id: `notification-${n.id}`,
          description: n.body ?? undefined,
          action: link ? { label: "Open", onClick: () => router.push(link) } : undefined,
        });
      })
      .subscribe();
    return () => {
      clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [supabase, userId, router]);

  return (
    <Link
      href="/notifications"
      className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "relative", className)}
      aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
      data-testid="notification-bell"
    >
      <Bell aria-hidden className="size-6" />
      {unread > 0 && (
        <span aria-hidden className="absolute -end-0.5 -top-0.5 min-w-5 rounded-full bg-highlight px-1 py-0.5 text-center text-xs font-bold leading-none text-highlight-foreground">
          {badgeCount(unread)}
        </span>
      )}
    </Link>
  );
}
