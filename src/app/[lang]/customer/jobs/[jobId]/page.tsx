import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionButton } from "@/components/shared/action-button";
import { requireRole } from "@/lib/auth/session";
import { getCities } from "@/features/locations/queries";
import { getServiceCategories } from "@/features/services/queries";
import { getMyAddresses } from "@/features/profile/queries";
import { getMyJobPost, listApplicants } from "@/features/jobs/queries";
import { JOB_STATUS_LABELS } from "@/features/jobs/schemas";
import { closeJobPostAction } from "@/features/jobs/actions";
import { ApplicantList, JobPostForm } from "@/features/jobs/components/job-forms";
import { JobHeading, JobTermsDetails } from "@/features/jobs/components/job-summary";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";

export const metadata: Metadata = { title: "Job post" };

export default function JobPostPage(props: PageProps<"/[lang]/customer/jobs/[jobId]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <JobPostPageContent {...props} />
    </Suspense>
  );
}

async function JobPostPageContent({ params }: PageProps<"/[lang]/customer/jobs/[jobId]">) {
  await requireRole(["customer"]);
  const { jobId } = await params;
  const post = await getMyJobPost(jobId);
  if (!post) notFound();
  const [applicants, addresses, categories, cities] = await Promise.all([listApplicants(post.id), getMyAddresses(), getServiceCategories(), getCities()]);
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const household = categories.filter((c) => !c.isHealthcare && c.allowedRoles.includes("house_helper"));
  const open = post.status === "open";
  const editable = open && !applicants.some((a) => a.status === "offered" || a.status === "hired");

  return (
    <>
      <p>
        <Link href="/customer/jobs" className="text-sm text-primary underline-offset-4 hover:underline">
          ← All job posts
        </Link>
      </p>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <JobHeading job={post} as="h2" services={post.categoryIds.map((id) => names.get(id)).filter(Boolean).join(", ")} />
        <div className="flex items-center gap-2">
          <Badge variant={open ? "default" : "secondary"}>{JOB_STATUS_LABELS[post.status]}</Badge>
          {open && (
            <ActionButton
              size="sm"
              variant="outline"
              action={closeJobPostAction.bind(null, post.id)}
              confirm="Close this job? Applicants who were not hired will be told the job is closed."
              success="Job closed."
            >
              Close job
            </ActionButton>
          )}
        </div>
      </header>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Terms</CardTitle>
          <CardDescription>What applicants see, together with the town and city. Your address stays private.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <JobTermsDetails job={post} />
          {editable && (
            <details className="rounded-2xl border bg-card p-5 shadow-sm">
              <summary className="cursor-pointer font-medium">Edit terms</summary>
              <div className="mt-4">
                <JobPostForm categories={household} cities={cities} post={post} />
              </div>
            </details>
          )}
        </CardContent>
      </Card>

      <section aria-labelledby="applicants-heading" className="flex flex-col gap-3">
        <h2 id="applicants-heading" className="text-xl font-semibold">
          Applicants
        </h2>
        <p className="text-sm text-muted-foreground">
          Applicants&apos; CNIC and documents are never shown. The badges show only whether GharSaathi staff checked their identity and police certificate.
        </p>
        <ApplicantList
          applicants={applicants}
          open={open}
          salary={post.monthlySalaryPkr}
          addresses={addresses.map((a) => ({ id: a.id, label: `${a.label} – ${a.areaName}, ${a.cityName}` }))}
        />
      </section>
    </>
  );
}
