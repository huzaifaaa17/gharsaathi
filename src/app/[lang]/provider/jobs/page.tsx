import type { Metadata } from "next";
import Link from "next/link";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { ActionButton } from "@/components/shared/action-button";
import { EmptyState, PageHeader } from "@/components/shared/dashboard-shell";
import { requireRole } from "@/lib/auth/session";
import { formatKarachi, formatPKR } from "@/lib/i18n/format";
import { getCities } from "@/features/locations/queries";
import { getMyVerification } from "@/features/verification/queries";
import { getServiceCategories } from "@/features/services/queries";
import { ENGAGEMENT_LABELS } from "@/features/services/labels";
import { listMyApplications, listOpenJobs } from "@/features/jobs/queries";
import { APPLICATION_STATUS_LABELS, JOB_ENGAGEMENTS } from "@/features/jobs/schemas";
import { withdrawApplicationAction } from "@/features/jobs/actions";
import { ApplyForm } from "@/features/jobs/components/job-forms";
import { JobHeading, JobTermsDetails } from "@/features/jobs/components/job-summary";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";

export const metadata: Metadata = { title: "Live-in and permanent jobs" };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default function ProviderJobsPage(props: PageProps<"/[lang]/provider/jobs">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <ProviderJobsPageContent {...props} />
    </Suspense>
  );
}

async function ProviderJobsPageContent({ searchParams }: PageProps<"/[lang]/provider/jobs">) {
  await requireRole(["house_helper"]);
  const sp = await searchParams;
  const city = /^\d{1,5}$/.test(one(sp.city)) ? Number(one(sp.city)) : undefined;
  const type = (JOB_ENGAGEMENTS as readonly string[]).includes(one(sp.type)) ? (one(sp.type) as (typeof JOB_ENGAGEMENTS)[number]) : undefined;
  const min = /^\d{1,7}$/.test(one(sp.min)) ? Number(one(sp.min)) : undefined;

  const [jobs, applications, cities, categories, verification] = await Promise.all([
    listOpenJobs({ cityId: city, engagementType: type, minSalary: min }),
    listMyApplications(),
    getCities(),
    getServiceCategories(),
    getMyVerification(),
  ]);
  const names = new Map(categories.map((c) => [c.id, c.name]));
  const verified = verification.status === "verified";

  return (
    <>
      <PageHeader
        title="Live-in and permanent jobs"
        description="Families post long-term jobs here. You see the terms and the general area; the family's address is shared only after you accept an offer."
      />

      <section aria-labelledby="my-apps" className="flex flex-col gap-3">
        <h2 id="my-apps" className="text-xl font-semibold">
          My applications
        </h2>
        {applications.length === 0 ? (
          <EmptyState title="No applications yet">Apply to a job below. Offers you receive appear here and under Bookings.</EmptyState>
        ) : (
          <ul className="flex flex-col gap-3">
            {applications.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-5 shadow-sm">
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <p className="font-medium">{a.title}</p>
                  <p className="text-sm text-muted-foreground">
                    {ENGAGEMENT_LABELS[a.engagementType]} · {formatPKR(a.monthlySalaryPkr)} / month · {[a.areaName, a.cityName].filter(Boolean).join(", ")} · applied{" "}
                    {formatKarachi(a.appliedAt, "d MMM")}
                  </p>
                </div>
                <Badge variant={a.status === "offered" || a.status === "hired" ? "default" : "secondary"}>{APPLICATION_STATUS_LABELS[a.status]}</Badge>
                {a.status === "offered" && a.bookingId && (
                  <Link href={`/provider/bookings/${a.bookingId}`} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
                    Review offer
                  </Link>
                )}
                {a.status === "hired" && a.bookingId && (
                  <Link href={`/provider/bookings/${a.bookingId}`} className="text-sm font-medium text-primary underline-offset-4 hover:underline">
                    View agreement
                  </Link>
                )}
                {(a.status === "applied" || a.status === "shortlisted") && (
                  <ActionButton size="sm" variant="ghost" action={withdrawApplicationAction.bind(null, a.id)} confirm="Withdraw this application?" success="Application withdrawn.">
                    Withdraw
                  </ActionButton>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="open-jobs" className="flex flex-col gap-3">
        <h2 id="open-jobs" className="text-xl font-semibold">
          Open jobs
        </h2>
        <form method="get" role="search" aria-label="Filter jobs" className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-5 shadow-sm">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="jf-city" className="text-sm font-medium">
              City
            </label>
            <NativeSelect id="jf-city" name="city" defaultValue={city?.toString() ?? ""}>
              <NativeSelectOption value="">All cities</NativeSelectOption>
              {cities.map((c) => (
                <NativeSelectOption key={c.id} value={c.id}>
                  {c.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="jf-type" className="text-sm font-medium">
              Type
            </label>
            <NativeSelect id="jf-type" name="type" defaultValue={type ?? ""}>
              <NativeSelectOption value="">Any</NativeSelectOption>
              {JOB_ENGAGEMENTS.map((e) => (
                <NativeSelectOption key={e} value={e}>
                  {ENGAGEMENT_LABELS[e]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="jf-min" className="text-sm font-medium">
              Minimum salary (PKR)
            </label>
            <Input id="jf-min" name="min" type="number" min={0} className="w-40" defaultValue={min ?? ""} />
          </div>
          <Button type="submit">Search</Button>
        </form>

        {!verified && (
          <Alert role="status">
            <AlertDescription>
              You can browse jobs now. To apply, your identity must be verified.{" "}
              <Link href="/account/verification" className="font-medium underline underline-offset-4">
                Identity verification
              </Link>
            </AlertDescription>
          </Alert>
        )}

        {jobs.length === 0 ? (
          <EmptyState title="No open jobs match">Try another city or type.</EmptyState>
        ) : (
          <ul className="flex flex-col gap-4">
            {jobs.map((j) => (
              <li key={j.id} className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <JobHeading job={j} services={j.categoryIds.map((id) => names.get(id)).filter(Boolean).join(", ")} />
                  {j.myStatus && j.myStatus !== "withdrawn" && <Badge>{APPLICATION_STATUS_LABELS[j.myStatus]}</Badge>}
                </div>
                <details className="rounded-lg border p-3">
                  <summary className="cursor-pointer text-sm font-medium">Full terms</summary>
                  <div className="mt-3">
                    <JobTermsDetails job={j} />
                  </div>
                </details>
                {verified && (!j.myStatus || j.myStatus === "withdrawn") && <ApplyForm jobId={j.id} />}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}
