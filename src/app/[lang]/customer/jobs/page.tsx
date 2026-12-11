import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/shared/dashboard-shell";
import { requireRole } from "@/lib/auth/session";
import { formatKarachi } from "@/lib/i18n/format";
import { getMyJobPosts } from "@/features/jobs/queries";
import { JOB_STATUS_LABELS } from "@/features/jobs/schemas";
import { JobHeading } from "@/features/jobs/components/job-summary";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";

export const metadata: Metadata = { title: "Live-in and permanent jobs" };

export default function CustomerJobsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <CustomerJobsPageContent />
    </Suspense>
  );
}

async function CustomerJobsPageContent() {
  await requireRole(["customer"]);
  const posts = await getMyJobPosts();
  return (
    <>
      <PageHeader
        title="Live-in and permanent jobs"
        description="Post a long-term job and identity-verified house helpers can apply. Applicants see the terms and your general area only. Your address is shared after they accept your offer."
        actions={
          <Link href="/customer/jobs/new" className={buttonVariants()}>
            Post a job
          </Link>
        }
      />
      {posts.length === 0 ? (
        <EmptyState title="No job posts yet">Describe the work, salary, days, room and food. You can post up to 5 open jobs.</EmptyState>
      ) : (
        <ul className="flex flex-col gap-3">
          {posts.map((p) => (
            <li key={p.id}>
              <Link
                href={`/customer/jobs/${p.id}`}
                className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border bg-card p-5 shadow-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <JobHeading job={p} />
                <div className="flex flex-col items-end gap-1 text-sm">
                  <Badge variant={p.status === "open" ? "default" : "secondary"}>{JOB_STATUS_LABELS[p.status]}</Badge>
                  <span className="text-muted-foreground">
                    {p.applicants} applicant{p.applicants === 1 ? "" : "s"} · posted {formatKarachi(p.createdAt, "d MMM")}
                  </span>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
