import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState, PageHeader } from "@/components/shared/dashboard-shell";
import { requireRole } from "@/lib/auth/session";
import { PROVIDER_ROLES } from "@/lib/auth/roles";
import { getCities } from "@/features/locations/queries";
import { getMyProfile, getMyProviderProfile } from "@/features/profile/queries";
import { AvatarUpload, BasicProfileForm, ProviderProfileForm } from "@/features/profile/components/profile-forms";
import { ApprovedCredentials } from "@/features/credentials/components/approved-credentials";
import { getPublicCredentials, getSpecialties } from "@/features/credentials/queries";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";

export const metadata: Metadata = { title: "My profile" };

export default function ProviderProfilePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <ProviderProfilePageContent />
    </Suspense>
  );
}

async function ProviderProfilePageContent() {
  const user = await requireRole(PROVIDER_ROLES);
  const healthcare = user.roles.includes("nurse") || user.roles.includes("physiotherapist");
  const [profile, provider, cities, credentials, specialties] = await Promise.all([
    getMyProfile(),
    getMyProviderProfile(),
    getCities(),
    healthcare ? getPublicCredentials(user.id) : Promise.resolve([]),
    healthcare ? getSpecialties() : Promise.resolve([]),
  ]);

  return (
    <>
      <PageHeader
        title="My profile"
        description="What customers see on your public page. Only your city and town are shown, never your home address, CNIC or documents."
      />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Photo and name</CardTitle>
          <CardDescription>A clear, friendly photo of your face helps families choose you.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <AvatarUpload profile={profile} />
          <BasicProfileForm profile={profile} cities={cities} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Professional details</CardTitle>
          <CardDescription>
            {healthcare
              ? "Describe your experience and specialties. Qualifications appear only after GharSaathi staff approve them."
              : "Describe your skills: cooking, cleaning, laundry, childcare or elderly help."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {provider ? (
            <ProviderProfileForm profile={provider} showLiveIn={user.roles.includes("house_helper")} />
          ) : (
            <EmptyState title="Provider profile not set up">Finish onboarding first, then come back here.</EmptyState>
          )}
        </CardContent>
      </Card>
      {healthcare && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Approved qualifications</CardTitle>
            <CardDescription>Shown on your profile exactly as below. Manage them on the Credentials page.</CardDescription>
          </CardHeader>
          <CardContent>
            <ApprovedCredentials credentials={credentials} specialties={specialties} />
          </CardContent>
        </Card>
      )}
    </>
  );
}
