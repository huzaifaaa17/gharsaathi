import type { Metadata } from "next";
import { Suspense } from "react";
import { Star } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { EmptyState, PageHeader } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { requireRole } from "@/lib/auth/session";
import { PROVIDER_ROLES } from "@/lib/auth/roles";
import { formatKarachi } from "@/lib/i18n/format";
import { getReviewsAboutMe } from "@/features/bookings/reviews";
import { Stars } from "@/features/marketplace/components/verification-badges";
import { ProviderReply } from "@/features/reviews/components/review-parts";
import { ReplyForm } from "@/features/reviews/components/reply-form";
import { ReportDialog } from "@/features/safety/components/safety-actions";

export const metadata: Metadata = { title: "Reviews" };

export default function ProviderReviewsPage() {
  return (
    <>
      <PageHeader
        title="Reviews"
        description="Customers can review you once a booking is completed, one review per booking. You can reply publicly, or report a review that breaks our guidelines."
      />
      <Suspense fallback={<PageLoading variant="list" />}>
        <Reviews />
      </Suspense>
    </>
  );
}

async function Reviews() {
  await requireRole(PROVIDER_ROLES);
  const reviews = await getReviewsAboutMe();
  const visible = reviews.filter((r) => !r.hidden);
  const avg = visible.length ? visible.reduce((n, r) => n + r.rating, 0) / visible.length : 0;
  if (reviews.length === 0) {
    return (
      <EmptyState icon={Star} title="No reviews yet">
        After you complete a booking, the customer is invited to leave a rating and a comment.
      </EmptyState>
    );
  }
  return (
    <>
      <div className="flex flex-wrap items-center gap-4 rounded-2xl border bg-card p-5 shadow-sm">
        <p className="text-4xl font-bold">{avg.toFixed(1)}</p>
        <div>
          <Stars avg={avg} count={visible.length} />
          <p className="text-sm text-muted-foreground">Average of reviews shown on your profile</p>
        </div>
      </div>
      <ul className="flex flex-col gap-3">
        {reviews.map((r) => (
          <li key={r.id} className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Stars avg={r.rating} count={1} />
              <div className="flex items-center gap-2">
                {r.hidden && <Badge variant="secondary">Hidden by moderators</Badge>}
                <span className="text-sm text-muted-foreground">{formatKarachi(r.createdAt, "d MMM yyyy")}</span>
              </div>
            </div>
            {r.comment ? <p>{r.comment}</p> : <p className="text-muted-foreground">Rating only, no comment.</p>}
            {r.reply && <ProviderReply reply={r.reply} repliedAt={r.repliedAt} name="you" />}
            {r.hidden ? (
              <p className="text-sm text-muted-foreground">This review is hidden and does not count towards your rating.</p>
            ) : (
              <div className="flex flex-col gap-3">
                <ReplyForm reviewId={r.id} initial={r.reply} />
                <ReportDialog subject={{ reviewId: r.id }} label="Report this review" title="Report a review" defaultReason="inappropriate_content" className="w-fit" />
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
