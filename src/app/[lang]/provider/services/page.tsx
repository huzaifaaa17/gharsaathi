import type { Metadata } from "next";
import Link from "next/link";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { requireRole } from "@/lib/auth/session";
import { PROVIDER_ROLES } from "@/lib/auth/roles";
import { getMyVerification } from "@/features/verification/queries";
import { getMyCredentials } from "@/features/credentials/queries";
import { todayInKarachi } from "@/features/onboarding/queries";
import { getMyServices, getServiceCategories } from "@/features/services/queries";
import { categoriesForRoles, offerableCategoryIds } from "@/features/services/eligibility";
import { ServiceForm } from "@/features/services/components/service-form";
import { ServiceList } from "@/features/services/components/service-list";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";

export const metadata: Metadata = { title: "Services and rates" };

const DESCRIPTION: Record<string, string> = {
  house_helper: "Cooking, cleaning and laundry by the hour, day or month, plus permanent and live-in work.",
  nurse: "Home nursing visits and hourly, daily or monthly care.",
  physiotherapist: "Individual sessions and rehabilitation packages, priced per session or per package.",
};

export default function ProviderServicesPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <ProviderServicesPageContent />
    </Suspense>
  );
}

async function ProviderServicesPageContent() {
  const user = await requireRole(PROVIDER_ROLES);
  const today = todayInKarachi();
  const [all, services, verification, credentials] = await Promise.all([getServiceCategories(), getMyServices(), getMyVerification(), getMyCredentials()]);
  const categories = categoriesForRoles(all, user.roles);
  const verifiedTypes = credentials
    .filter((c) => c.status === "verified" && (!c.expiresOn || c.expiresOn >= today))
    .map((c) => c.type as string);
  const offerable = offerableCategoryIds(categories, {
    roles: user.roles,
    identityVerified: verification.status === "verified",
    verifiedCredentialTypes: verifiedTypes,
  });
  const blockedHealthcare = categories.filter((c) => c.isHealthcare && !offerable.includes(c.id));

  return (
    <>
      <PageHeader
        title="Services and rates"
        description={user.roles.map((r) => DESCRIPTION[r]).filter(Boolean).join(" ")}
      />
      {verification.status !== "verified" && (
        <Alert role="status">
          <AlertDescription>
            You can prepare services now, but customers can book them only after your identity is verified.{" "}
            <Link href="/account/verification" className="font-medium underline underline-offset-4">
              Identity verification
            </Link>
          </AlertDescription>
        </Alert>
      )}
      {verification.status === "verified" && blockedHealthcare.length > 0 && (
        <Alert role="status">
          <AlertDescription>
            {blockedHealthcare.map((c) => c.name).join(" and ")} can be published only after your qualifications
            {user.roles.includes("nurse") ? " and nursing council registration" : ""} are approved.{" "}
            <Link href="/account/credentials" className="font-medium underline underline-offset-4">
              Credentials
            </Link>
          </AlertDescription>
        </Alert>
      )}
      <ServiceList services={services} categories={categories} offerable={offerable} />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add a service</CardTitle>
          <CardDescription>Set the price customers pay you. The type of work decides which price options are allowed.</CardDescription>
        </CardHeader>
        <CardContent>
          <ServiceForm categories={categories} />
        </CardContent>
      </Card>
    </>
  );
}
