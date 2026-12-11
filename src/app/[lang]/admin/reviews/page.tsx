import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { buttonVariants } from "@/components/ui/button";
import { Pagination } from "@/features/admin/components/admin-ui";
import { ReviewModerationCard } from "@/features/admin/components/review-moderation";
import { listReviews } from "@/features/admin/queries";
import { REVIEW_FILTERS, REVIEW_FILTER_LABELS, parseReviewFilter } from "@/features/reviews/schemas";

export const metadata: Metadata = { title: "Reviews" };

export default function AdminReviewsPage({ searchParams }: PageProps<"/[lang]/admin/reviews">) {
  return (
    <>
      <PageHeader
        title="Reviews"
        description="Customers can review a booking once, after it is completed. Hide reviews that break the guidelines (abuse, personal details, fake reviews). Every change is audited."
      />
      <Suspense fallback={<PageLoading variant="list" />}>
        <Reviews searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Reviews({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const filter = parseReviewFilter(sp.filter);
  const page = Math.max(1, Number.parseInt(String(sp.page ?? "1"), 10) || 1);
  const result = await listReviews(filter, page);
  return (
    <>
      <nav aria-label="Filter reviews">
        <ul className="flex flex-wrap gap-2">
          {REVIEW_FILTERS.map((f) => (
            <li key={f}>
              <Link
                href={f === "all" ? "/admin/reviews" : `/admin/reviews?filter=${f}`}
                aria-current={f === filter ? "page" : undefined}
                className={buttonVariants({ variant: f === filter ? "default" : "outline", size: "sm" })}
              >
                {REVIEW_FILTER_LABELS[f]}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {result.rows.length === 0 ? (
        <p className="rounded-2xl border bg-card p-6 shadow-sm">No reviews here.</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {result.rows.map((r) => (
            <li key={r.id}>
              <ReviewModerationCard review={r} />
            </li>
          ))}
        </ul>
      )}
      <Pagination basePath="/admin/reviews" page={result.page} pageCount={result.pageCount} total={result.total} params={{ filter: filter === "all" ? undefined : filter }} />
    </>
  );
}
