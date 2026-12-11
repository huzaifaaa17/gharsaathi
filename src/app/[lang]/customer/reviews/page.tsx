import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/shared/dashboard-shell";
import { requireRole } from "@/lib/auth/session";
import { formatKarachi } from "@/lib/i18n/format";
import { getMyReviewState } from "@/features/bookings/reviews";
import { bookingWhen } from "@/features/bookings/components/booking-list";
import { Stars } from "@/features/marketplace/components/verification-badges";
import { ProviderReply } from "@/features/reviews/components/review-parts";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";

export const metadata: Metadata = { title: "Reviews" };

export default function ReviewsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <ReviewsPageContent />
    </Suspense>
  );
}

async function ReviewsPageContent() {
  await requireRole(["customer"]);
  const { written, toReview } = await getMyReviewState();
  return (
    <>
      <PageHeader title="Reviews" description="You can review a provider once a booking is completed. Reviews are public but show only your rating and comment, not your name or address." />
      <section aria-labelledby="todo-heading" className="flex flex-col gap-3">
        <h2 id="todo-heading" className="text-xl font-semibold">
          Waiting for your review
        </h2>
        {toReview.length === 0 ? (
          <EmptyState title="Nothing to review" />
        ) : (
          <ul className="flex flex-col gap-3">
            {toReview.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-5 shadow-sm">
                <div className="flex min-w-0 flex-1 flex-col">
                  <p className="font-medium">
                    {b.serviceTitle ?? b.categoryName} · {b.counterpartName}
                  </p>
                  <p className="text-sm text-muted-foreground">{bookingWhen(b)}</p>
                </div>
                <Link href={`/customer/bookings/${b.id}`} className={buttonVariants({ size: "sm" })}>
                  Write a review
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-labelledby="written-heading" className="flex flex-col gap-3">
        <h2 id="written-heading" className="text-xl font-semibold">
          Your reviews
        </h2>
        {written.length === 0 ? (
          <EmptyState title="No reviews yet" />
        ) : (
          <ul className="flex flex-col gap-3">
            {written.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 rounded-2xl border bg-card p-5 shadow-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium">{r.booking ? `${r.booking.serviceTitle ?? r.booking.categoryName} · ${r.booking.counterpartName}` : "Booking"}</p>
                  {r.hidden && <Badge variant="secondary">Hidden by moderators</Badge>}
                </div>
                <Stars avg={r.rating} count={1} />
                {r.comment && <p>{r.comment}</p>}
                <p className="text-sm text-muted-foreground">{formatKarachi(r.createdAt, "d MMM yyyy")}</p>
                {r.hidden && (
                  <p className="text-sm text-muted-foreground">
                    Moderators hid this review because it did not follow our review guidelines. It no longer counts towards the provider&apos;s rating.
                  </p>
                )}
                {r.reply && <ProviderReply reply={r.reply} repliedAt={r.repliedAt} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
