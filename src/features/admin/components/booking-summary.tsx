import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { BOOKING_STATUS_LABELS, BOOKING_STATUS_VARIANT, PAYMENT_STATUS_LABELS } from "@/features/bookings/status";
import { ENGAGEMENT_LABELS } from "@/features/services/labels";
import { formatKarachi, formatPKR } from "@/lib/i18n/format";
import type { AdminBookingRow } from "../queries";
import { Facts } from "./admin-ui";

/** Booking facts for admins. Area only — the exact home address is never shown here. */
export function BookingFacts({ b }: { b: AdminBookingRow }) {
  return (
    <Facts
      items={[
        [
          "Status",
          <span key="s" className="flex flex-wrap gap-2">
            <Badge variant={BOOKING_STATUS_VARIANT[b.status]}>{BOOKING_STATUS_LABELS[b.status]}</Badge>
            <Badge variant={b.paymentStatus === "disputed" ? "destructive" : "outline"}>{PAYMENT_STATUS_LABELS[b.paymentStatus]}</Badge>
          </span>,
        ],
        ["Service", `${b.category} · ${ENGAGEMENT_LABELS[b.engagementType]}`],
        [
          "Customer",
          <Link key="c" href={`/admin/users/${b.customerId}`} className="underline underline-offset-4">
            {b.customerName}
          </Link>,
        ],
        [
          "Provider",
          <Link key="p" href={`/admin/users/${b.providerId}`} className="underline underline-offset-4">
            {b.providerName}
          </Link>,
        ],
        ["When", `${formatKarachi(b.startsAt)}${b.endsAt ? ` → ${formatKarachi(b.endsAt)}` : ""}`],
        ["Area", b.area || "—"],
        ["Total", formatPKR(b.totalPricePkr)],
        ["Requested", formatKarachi(b.createdAt)],
        ...(b.cancellationReason ? ([["Cancellation", b.cancellationReason]] as [string, string][]) : []),
        ...(b.disputeReason ? ([["Dispute", b.disputeReason]] as [string, string][]) : []),
      ]}
    />
  );
}
