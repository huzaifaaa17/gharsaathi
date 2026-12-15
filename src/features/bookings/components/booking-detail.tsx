import Link from "next/link";
import { notFound } from "next/navigation";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { UserAvatar } from "@/components/shared/user-avatar";
import { AccountStatusBadge } from "@/components/shared/account-status-badge";
import { requireUser } from "@/lib/auth/session";
import { formatKarachi, formatPKR } from "@/lib/i18n/format";
import { earliestBookableStart, formatDuration } from "@/lib/time";
import { ENGAGEMENT_LABELS, PRICING_LABELS, isEmployment } from "@/features/services/labels";
import { MessageButton } from "@/features/messaging/components/message-button";
import { getBooking } from "../queries";
import { PAYMENT_STATUS_LABELS, bookingActions, responseDeadlineText, type BookingRole } from "../status";
import { BookingActionPanel } from "./booking-action-panel";
import { BookingStatusBadge, bookingWhen } from "./booking-list";
import { EmploymentTermsList } from "./employment-terms";

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  );
}

/** Booking page body shared by the customer and provider dashboards. */
export async function BookingDetailView({ bookingId, role }: { bookingId: string; role: BookingRole }) {
  const user = await requireUser();
  const b = await getBooking(bookingId);
  // Each dashboard only shows bookings where the user has that side.
  if (!b || (role === "customer" ? b.customerId : b.providerId) !== user.id) notFound();

  const employment = isEmployment(b.engagementType);
  const actions = bookingActions(
    {
      status: b.status,
      engagementType: b.engagementType,
      isHealthcare: b.isHealthcare,
      startsAt: b.startsAt,
      endsAt: b.endsAt,
      responseDueAt: b.responseDueAt,
      packageId: b.packageId,
      proposedStartsAt: b.proposedStartsAt,
      proposedBy: b.proposedBy,
      rescheduleCount: b.rescheduleCount,
      paymentStatus: b.paymentStatus,
      hasReview: !!b.review,
      noticeGiven: !!b.employment?.noticeGivenAt,
    },
    role,
    user.id,
  );
  const base = role === "customer" ? "/customer/bookings" : "/provider/bookings";
  const minutes = b.endsAt ? Math.round((new Date(b.endsAt).getTime() - new Date(b.startsAt).getTime()) / 60_000) : null;

  return (
    <>
      <p>
        <Link href={base} className="text-sm text-primary underline-offset-4 hover:underline">
          ← All bookings
        </Link>
      </p>
      <PageHeader
        title={b.serviceTitle ?? b.categoryName}
        description={`${ENGAGEMENT_LABELS[b.engagementType]} · ${bookingWhen(b)}`}
        actions={<BookingStatusBadge status={b.status} />}
      />

      {b.status === "pending" && (
        <Alert>
          <AlertTitle>{role === "customer" ? "Waiting for the provider" : "New request"}</AlertTitle>
          <AlertDescription>
            {responseDeadlineText(b.responseDueAt)} Pending requests do not reserve the time: the first request the provider
            accepts gets the slot, and overlapping requests are then declined automatically.
          </AlertDescription>
        </Alert>
      )}
      {b.proposedStartsAt && b.proposedBy === user.id && (b.status === "pending" || b.status === "confirmed") && (
        <Alert>
          <AlertTitle>Your proposed time is waiting for an answer</AlertTitle>
          <AlertDescription>{formatKarachi(b.proposedStartsAt, "EEE d MMM yyyy, h:mm a")}</AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{role === "customer" ? "Provider" : "Customer"}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex items-center gap-3">
              <UserAvatar name={b.counterpartName} url={b.counterpartAvatarUrl} />
              <div className="flex flex-col">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{b.counterpartName}</span>
                  <AccountStatusBadge status={b.counterpartStatus} />
                </span>
                {role === "customer" && (
                  <Link href={`/providers/${b.providerId}`} className="text-sm text-primary underline-offset-4 hover:underline">
                    View profile
                  </Link>
                )}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <MessageButton userId={b.counterpartId} />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Details</CardTitle>
          </CardHeader>
          <CardContent>
            <dl className="grid grid-cols-[8rem_1fr] gap-x-4 gap-y-2">
              <Row label="Service">{b.categoryName}</Row>
              {!employment && minutes !== null && <Row label="Length">{formatDuration(minutes)}</Row>}
              <Row label="Price">
                {employment
                  ? `${formatPKR(b.totalPricePkr)} per month`
                  : b.pricingUnit === "package"
                    ? `${formatPKR(b.totalPricePkr)} (share of the package price)`
                    : `${formatPKR(b.unitPricePkr)} ${PRICING_LABELS[b.pricingUnit]} × ${b.quantity} = ${formatPKR(b.totalPricePkr)}`}
              </Row>
              <Row label="Payment">{PAYMENT_STATUS_LABELS[b.paymentStatus]} · cash to the provider</Row>
              <Row label="Area">
                {b.areaName}
                {b.cityName ? `, ${b.cityName}` : ""}
              </Row>
              <Row label="Requested">{formatKarachi(b.createdAt)}</Row>
              {b.rescheduleCount > 0 && <Row label="Rescheduled">{b.rescheduleCount}×</Row>}
            </dl>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Address</CardTitle>
        </CardHeader>
        <CardContent className="text-sm">
          {b.address ? (
            <address className="not-italic">
              {b.address.label}: {b.address.addressLine}, {b.address.areaName}, {b.address.cityName}
              {b.address.landmark ? ` (near ${b.address.landmark})` : ""}
            </address>
          ) : (
            <p className="text-muted-foreground">
              {b.areaName}
              {b.cityName ? `, ${b.cityName}` : ""}. The full address is shared with you only after you accept the booking.
            </p>
          )}
        </CardContent>
      </Card>

      {b.household && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Household</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p>
              {[
                b.household.householdSize ? `${b.household.householdSize} people` : null,
                b.household.hasElderly ? "elderly family members" : null,
                b.household.hasChildren ? "children" : null,
                b.household.hasPets ? "pets" : null,
              ]
                .filter(Boolean)
                .join(" · ") || "No details given."}
            </p>
            {b.household.careNotes && <p className="mt-2 whitespace-pre-line">{b.household.careNotes}</p>}
          </CardContent>
        </Card>
      )}

      {b.employment && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {b.status === "confirmed" || b.status === "completed" ? "Agreed terms" : "Proposed terms"}
              {b.employment.fromJobPost ? " (from a job post)" : ""}
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <EmploymentTermsList terms={{ ...b.employment, liveIn: b.engagementType === "live_in" }} />
            {b.employment.noticeGivenAt && (
              <Alert>
                <AlertTitle>Notice given</AlertTitle>
                <AlertDescription>
                  Notice was given on {formatKarachi(b.employment.noticeGivenAt, "d MMM yyyy")}
                  {b.employment.terminatedBy === user.id ? " by you" : ""}. Last working day: {b.employment.endDate}.
                  {b.employment.terminationReason ? ` Reason: ${b.employment.terminationReason}` : ""}
                </AlertDescription>
              </Alert>
            )}
          </CardContent>
        </Card>
      )}

      {b.packageSessions.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Package sessions</CardTitle>
          </CardHeader>
          <CardContent>
            <ol className="flex flex-col gap-2">
              {b.packageSessions.map((s, i) => (
                <li key={s.id} className="flex items-center justify-between gap-2 text-sm">
                  <Link href={`${base}/${s.id}`} className={s.id === b.id ? "font-semibold" : "text-primary underline-offset-4 hover:underline"}>
                    Session {i + 1}: {formatKarachi(s.startsAt, "EEE d MMM yyyy, h:mm a")}
                  </Link>
                  <BookingStatusBadge status={s.status} />
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      )}

      {(b.customerNote || b.providerNote || b.cancellationReason || b.disputeReason) && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Notes</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {b.customerNote && <p>Customer: {b.customerNote}</p>}
            {b.providerNote && <p>Provider: {b.providerNote}</p>}
            {b.cancellationReason && (
              <p>
                Cancelled{b.cancelledBy === user.id ? " by you" : ""}: {b.cancellationReason}
              </p>
            )}
            {b.disputeReason && <p>Payment dispute: {b.disputeReason}</p>}
          </CardContent>
        </Card>
      )}

      {b.review && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Review</CardTitle>
          </CardHeader>
          <CardContent className="text-sm">
            <p aria-label={`${b.review.rating} out of 5 stars`}>{"★".repeat(b.review.rating) + "☆".repeat(5 - b.review.rating)}</p>
            {b.review.comment && <p className="mt-1">{b.review.comment}</p>}
          </CardContent>
        </Card>
      )}

      <BookingActionPanel
        bookingId={b.id}
        packageId={b.packageId}
        role={role}
        actions={actions}
        counterpartId={b.counterpartId}
        counterpartName={b.counterpartName}
        employment={employment}
        proposal={b.proposedStartsAt && b.proposedBy !== user.id ? { startsAt: b.proposedStartsAt, note: b.proposalNote } : null}
        minStart={earliestBookableStart()}
      />
    </>
  );
}
