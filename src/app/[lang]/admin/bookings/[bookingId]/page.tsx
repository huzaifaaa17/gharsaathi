import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { buttonVariants } from "@/components/ui/button";
import { AuditTable, Section } from "@/features/admin/components/admin-ui";
import { BookingFacts } from "@/features/admin/components/booking-summary";
import { PaymentStatusForm } from "@/features/admin/components/payment-status-form";
import { ReasonForm } from "@/features/admin/components/reason-form";
import { cancelBookingAction } from "@/features/admin/actions";
import { getBooking } from "@/features/admin/queries";
import { REPORT_REASON_LABELS, REPORT_STATUS_LABELS } from "@/features/reports/schemas";

export const metadata: Metadata = { title: "Booking" };

export default function BookingPage({ params }: PageProps<"/[lang]/admin/bookings/[bookingId]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <BookingDetail params={params} />
    </Suspense>
  );
}

async function BookingDetail({ params }: { params: PageProps<"/[lang]/admin/bookings/[bookingId]">["params"] }) {
  const { bookingId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(bookingId)) notFound();
  const b = await getBooking(bookingId);
  if (!b) notFound();
  const cancellable = b.status === "pending" || b.status === "confirmed";
  return (
    <>
      <PageHeader
        title={`Booking: ${b.category}`}
        actions={
          <Link href="/admin/bookings" className={buttonVariants({ variant: "outline" })}>
            All bookings
          </Link>
        }
      />
      <Section title="Details">
        <BookingFacts b={b} />
      </Section>

      {b.reports.length > 0 && (
        <Section title="Reports about this booking">
          <ul className="flex flex-col gap-2">
            {b.reports.map((r) => (
              <li key={r.id}>
                <Link href={`/admin/reports/${r.id}`} className="underline underline-offset-4">
                  {REPORT_REASON_LABELS[r.reason]}
                </Link>{" "}
                <span className="text-sm text-muted-foreground">
                  from {r.reporterName} · {REPORT_STATUS_LABELS[r.status]}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="Payment">
        <PaymentStatusForm bookingId={b.id} current={b.paymentStatus} />
      </Section>

      {cancellable && (
        <Section title="Cancel booking">
          <ReasonForm
            action={cancelBookingAction.bind(null, b.id)}
            submitLabel="Cancel this booking"
            variant="destructive"
            success="Booking cancelled. Both people were notified."
            confirm="Cancel this booking for both the customer and the provider?"
            description="Both the customer and the provider see this reason."
          />
        </Section>
      )}

      <Section title="Admin actions on this booking">
        <AuditTable rows={b.audit} showTarget={false} />
      </Section>
    </>
  );
}
