import type { Metadata } from "next";
import Link from "next/link";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { requireRole } from "@/lib/auth/session";
import { getCities } from "@/features/locations/queries";
import { getServiceCategories } from "@/features/services/queries";
import { getMyVerification } from "@/features/verification/queries";
import { JobPostForm } from "@/features/jobs/components/job-forms";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";

export const metadata: Metadata = { title: "Post a job" };

export default function NewJobPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <NewJobPageContent />
    </Suspense>
  );
}

async function NewJobPageContent() {
  await requireRole(["customer"]);
  const [categories, cities, verification] = await Promise.all([getServiceCategories(), getCities(), getMyVerification()]);
  const household = categories.filter((c) => !c.isHealthcare && c.allowedRoles.includes("house_helper"));
  return (
    <>
      <PageHeader title="Post a job" description="For permanent, part-time or live-in house help. Salary is monthly, in PKR." />
      {verification.status !== "verified" ? (
        <Alert role="status">
          <AlertDescription>
            Only identity-verified customers can post jobs.{" "}
            <Link href="/account/verification" className="font-medium underline underline-offset-4">
              Verify your identity
            </Link>
          </AlertDescription>
        </Alert>
      ) : (
        <Card>
          <CardContent>
            <JobPostForm categories={household} cities={cities} />
          </CardContent>
        </Card>
      )}
    </>
  );
}
