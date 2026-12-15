import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Bell } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { getNotifications } from "@/features/notifications/queries";
import { parseNotificationFilter } from "@/features/notifications/format";
import { MarkAllReadButton, NotificationList, NotificationsPager } from "@/features/notifications/components/notification-list";

export const metadata: Metadata = { title: "Notifications" };

export default function NotificationsPage({ searchParams }: PageProps<"/[lang]/notifications">) {
  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:py-10">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl sm:text-3xl font-bold text-primary md:text-4xl">Notifications</h1>
        <p className="text-lg text-muted-foreground">
          Booking updates, messages, verification decisions and reminders. New ones appear here as they happen.
        </p>
      </div>
      <Suspense fallback={<PageLoading variant="list" />}>
        <Notifications searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Notifications({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const filter = parseNotificationFilter(sp.filter);
  const page = Math.max(1, Number.parseInt(String(sp.page ?? "1"), 10) || 1);
  const { items, hasMore } = await getNotifications(filter, page);
  const anyUnread = items.some((n) => !n.readAt);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Filter notifications" className="flex gap-2">
          <Link href="/notifications" aria-current={filter === "all" ? "page" : undefined} className={buttonVariants({ variant: filter === "all" ? "default" : "outline", size: "sm" })}>
            All
          </Link>
          <Link href="/notifications?filter=unread" aria-current={filter === "unread" ? "page" : undefined} className={buttonVariants({ variant: filter === "unread" ? "default" : "outline", size: "sm" })}>
            Unread
          </Link>
        </nav>
        <MarkAllReadButton disabled={!anyUnread} />
      </div>
      {items.length === 0 ? (
        <EmptyState icon={Bell} title={filter === "unread" ? "You're all caught up" : "No notifications yet"}>
          We will let you know here when something happens with your bookings, messages or verification.
        </EmptyState>
      ) : (
        <NotificationList items={items} />
      )}
      <NotificationsPager page={page} hasMore={hasMore} filter={filter} />
    </>
  );
}
