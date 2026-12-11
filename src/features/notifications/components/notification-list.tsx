"use client";

import { useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bell, BadgeCheck, CalendarCheck, Briefcase, MessageCircle, ShieldAlert, Star, Store, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { formatKarachi } from "@/lib/i18n/format";
import { cn } from "@/lib/utils";
import { CATEGORY_LABELS, notificationCategory, safeNotificationLink, type NotificationCategory } from "../format";
import { deleteNotificationAction, markAllNotificationsReadAction, markNotificationReadAction } from "../actions";
import type { AppNotification } from "../queries";

const ICONS: Record<NotificationCategory, typeof Bell> = {
  booking: CalendarCheck,
  message: MessageCircle,
  verification: BadgeCheck,
  review: Star,
  safety: ShieldAlert,
  job: Briefcase,
  listing: Store,
  other: Bell,
};

export function MarkAllReadButton({ disabled }: { disabled: boolean }) {
  const [pending, start] = useTransition();
  const router = useRouter();
  return (
    <Button
      variant="outline"
      disabled={disabled || pending}
      onClick={() =>
        start(async () => {
          const r = await markAllNotificationsReadAction();
          if (!r.ok) toast.error(r.error);
          else router.refresh();
        })
      }
    >
      Mark all as read
    </Button>
  );
}

export function NotificationList({ items }: { items: AppNotification[] }) {
  const [pending, start] = useTransition();
  const router = useRouter();

  const open = (n: AppNotification) => {
    const link = safeNotificationLink(n.link);
    start(async () => {
      if (!n.readAt) await markNotificationReadAction(n.id);
      if (link) router.push(link);
      else router.refresh();
    });
  };
  const remove = (n: AppNotification) =>
    start(async () => {
      const r = await deleteNotificationAction(n.id);
      if (!r.ok) toast.error(r.error);
      else router.refresh();
    });

  return (
    <ul className="flex flex-col gap-3" aria-busy={pending}>
      {items.map((n) => {
        const category = notificationCategory(n.type);
        const Icon = ICONS[category];
        const unread = !n.readAt;
        const link = safeNotificationLink(n.link);
        return (
          <li
            key={n.id}
            className={cn(
              "flex items-start gap-4 rounded-2xl border bg-card p-5 shadow-sm",
              unread && "border-primary/40 bg-primary-soft/40",
            )}
          >
            <span className={cn("mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-full", unread ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
              <Icon aria-hidden className="size-5" />
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold">{n.title}</p>
                {unread && <Badge variant="highlight">New</Badge>}
              </div>
              {n.body && <p className="text-muted-foreground">{n.body}</p>}
              <p className="text-sm text-muted-foreground">
                {CATEGORY_LABELS[category]} · {formatKarachi(n.createdAt)}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                {link ? (
                  <Button size="sm" disabled={pending} onClick={() => open(n)}>
                    Open
                  </Button>
                ) : (
                  unread && (
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => open(n)}>
                      Mark as read
                    </Button>
                  )
                )}
                <Button size="sm" variant="ghost" disabled={pending} onClick={() => remove(n)} aria-label={`Delete notification: ${n.title}`}>
                  <Trash2 aria-hidden className="size-4" />
                  Delete
                </Button>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export function NotificationsPager({ page, hasMore, filter }: { page: number; hasMore: boolean; filter: string }) {
  if (page <= 1 && !hasMore) return null;
  const href = (p: number) => `/notifications?${new URLSearchParams({ ...(filter !== "all" ? { filter } : {}), page: String(p) })}`;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3">
      {page > 1 ? <Link href={href(page - 1)} className="font-semibold">← Newer</Link> : <span />}
      {hasMore && <Link href={href(page + 1)} className="font-semibold">Older →</Link>}
    </nav>
  );
}
