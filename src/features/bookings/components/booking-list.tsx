import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/shared/dashboard-shell";
import { UserAvatar } from "@/components/shared/user-avatar";
import { AccountStatusBadge } from "@/components/shared/account-status-badge";
import { formatKarachi, formatPKR } from "@/lib/i18n/format";
import { ENGAGEMENT_LABELS, isEmployment } from "@/features/services/labels";
import { BOOKING_STATUS_LABELS, BOOKING_STATUS_VARIANT, type BookingStatus } from "../status";
import type { BookingSummary } from "../queries";

export function BookingStatusBadge({ status }: { status: BookingStatus }) {
  return <Badge variant={BOOKING_STATUS_VARIANT[status]}>{BOOKING_STATUS_LABELS[status]}</Badge>;
}

export function bookingWhen(b: Pick<BookingSummary, "engagementType" | "startsAt" | "endsAt">): string {
  if (isEmployment(b.engagementType)) {
    return `From ${formatKarachi(b.startsAt, "d MMM yyyy")}${b.endsAt ? ` to ${formatKarachi(new Date(new Date(b.endsAt).getTime() - 1), "d MMM yyyy")}` : " (ongoing)"}`;
  }
  const sameDay = b.endsAt && formatKarachi(b.startsAt, "yyyyMMdd") === formatKarachi(b.endsAt, "yyyyMMdd");
  return b.endsAt
    ? `${formatKarachi(b.startsAt, "EEE d MMM yyyy, h:mm a")} – ${formatKarachi(b.endsAt, sameDay ? "h:mm a" : "EEE d MMM, h:mm a")}`
    : formatKarachi(b.startsAt, "EEE d MMM yyyy, h:mm a");
}

/** Cards linking to booking details; `basePath` is /customer/bookings or /provider/bookings. */
export function BookingList({
  bookings,
  basePath,
  emptyTitle,
  emptyText,
  userId,
}: {
  bookings: readonly BookingSummary[];
  basePath: string;
  emptyTitle: string;
  emptyText?: string;
  userId: string;
}) {
  if (!bookings.length) return <EmptyState title={emptyTitle}>{emptyText}</EmptyState>;
  return (
    <ul className="flex flex-col gap-3">
      {bookings.map((b) => (
        <li key={b.id}>
          <Link
            href={`${basePath}/${b.id}`}
            className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50 sm:flex-row sm:items-center"
          >
            <UserAvatar name={b.counterpartName} url={b.counterpartAvatarUrl} size="sm" />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="flex flex-wrap items-center gap-2 font-medium">
                <span>
                  {b.serviceTitle ?? b.categoryName} · {b.counterpartName}
                </span>
                <AccountStatusBadge status={b.counterpartStatus} />
              </p>
              <p className="text-sm text-muted-foreground">{bookingWhen(b)}</p>
              <p className="text-sm text-muted-foreground">
                {ENGAGEMENT_LABELS[b.engagementType]}
                {b.packageId ? " · package session" : ""}
                {b.followUpOf ? " · follow-up" : ""} · {b.areaName}
                {b.cityName ? `, ${b.cityName}` : ""}
              </p>
            </div>
            <div className="flex flex-row items-center gap-2 sm:flex-col sm:items-end">
              <BookingStatusBadge status={b.status} />
              {b.proposedStartsAt && b.proposedBy !== userId && (b.status === "pending" || b.status === "confirmed") && (
                <Badge variant="outline">New time proposed</Badge>
              )}
              <span className="text-sm font-semibold">
                {formatPKR(b.totalPricePkr)}
                {isEmployment(b.engagementType) ? " / month" : ""}
              </span>
            </div>
          </Link>
        </li>
      ))}
    </ul>
  );
}
