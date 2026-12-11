import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Stars } from "@/features/marketplace/components/verification-badges";
import { formatKarachi } from "@/lib/i18n/format";
import { setReviewHiddenAction } from "../actions";
import type { AdminReviewRow } from "../queries";
import { ReasonForm } from "./reason-form";

/** One review with its moderation controls (hide / restore with an audited reason). */
export function ReviewModerationCard({ review: r }: { review: AdminReviewRow }) {
  return (
    <article className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Stars avg={r.rating} count={1} />
        <div className="flex flex-wrap items-center gap-2">
          {r.openReports > 0 && <Badge variant="highlight">{r.openReports === 1 ? "1 open report" : `${r.openReports} open reports`}</Badge>}
          {r.hidden ? <Badge variant="secondary">Hidden</Badge> : <Badge variant="success">Visible</Badge>}
        </div>
      </div>
      {r.comment ? <p>{r.comment}</p> : <p className="text-muted-foreground">Rating only, no comment.</p>}
      {r.reply && (
        <p className="rounded-xl bg-muted p-3 text-sm">
          <span className="font-semibold">Provider reply:</span> {r.reply}
        </p>
      )}
      <p className="text-sm text-muted-foreground">
        By <Link href={`/admin/users/${r.customerId}`}>{r.customerName}</Link> about <Link href={`/admin/users/${r.providerId}`}>{r.providerName}</Link> ·{" "}
        {formatKarachi(r.createdAt, "d MMM yyyy")} · <Link href={`/admin/bookings/${r.bookingId}`}>Booking</Link>
      </p>
      {r.hidden && r.hiddenReason && <p className="text-sm">Hidden because: {r.hiddenReason}</p>}
      {r.hidden ? (
        <ReasonForm action={setReviewHiddenAction.bind(null, r.id, false)} submitLabel="Restore review" success="Review restored." variant="outline" />
      ) : (
        <ReasonForm
          action={setReviewHiddenAction.bind(null, r.id, true)}
          submitLabel="Hide review"
          description="The reviewer is told it was hidden. The reason is kept in the audit log."
          success="Review hidden."
          confirm="Hide this review? It will disappear from the provider's profile and stop counting towards their rating."
          variant="destructive"
        />
      )}
    </article>
  );
}
