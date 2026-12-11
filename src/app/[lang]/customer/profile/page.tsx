import type { Metadata } from "next";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionButton } from "@/components/shared/action-button";
import { EmptyState, PageHeader } from "@/components/shared/dashboard-shell";
import { requireRole } from "@/lib/auth/session";
import { getCities } from "@/features/locations/queries";
import { getMyAddresses, getMyProfile, getMySeekerProfile } from "@/features/profile/queries";
import { deleteAddressAction, setPrimaryAddressAction } from "@/features/profile/actions";
import { AddressForm, AvatarUpload, BasicProfileForm, SeekerProfileForm } from "@/features/profile/components/profile-forms";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";

export const metadata: Metadata = { title: "Profile and addresses" };

export default function CustomerProfilePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <CustomerProfilePageContent />
    </Suspense>
  );
}

async function CustomerProfilePageContent() {
  await requireRole(["customer"]);
  const [profile, seeker, addresses, cities] = await Promise.all([getMyProfile(), getMySeekerProfile(), getMyAddresses(), getCities()]);
  return (
    <>
      <PageHeader title="Profile and addresses" description="Providers see your name, photo and general area. Your full address is shared only with a provider whose booking you confirmed." />
      <Card>
        <CardHeader>
          <CardTitle className="text-base">About you</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          <AvatarUpload profile={profile} />
          <BasicProfileForm profile={profile} cities={cities} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Household</CardTitle>
          <CardDescription>Helps providers prepare. Shared with providers you book.</CardDescription>
        </CardHeader>
        <CardContent>
          <SeekerProfileForm profile={seeker} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Service addresses</CardTitle>
          <CardDescription>Private. Never shown in the marketplace or to providers before a booking is confirmed.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {addresses.length === 0 ? (
            <EmptyState title="No addresses yet">Add the address where you need help. You need one to send a booking request.</EmptyState>
          ) : (
            <ul className="flex flex-col gap-3">
              {addresses.map((a) => (
                <li key={a.id} className="flex flex-wrap items-start gap-3 rounded-2xl border bg-card p-5 shadow-sm">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <p className="flex items-center gap-2 font-medium">
                      {a.label} {a.isPrimary && <Badge variant="secondary">Primary</Badge>}
                    </p>
                    <p className="text-sm">{a.addressLine}</p>
                    <p className="text-sm text-muted-foreground">
                      {[a.areaName, a.cityName].join(", ")}
                      {a.landmark ? ` · near ${a.landmark}` : ""}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    {!a.isPrimary && (
                      <ActionButton size="sm" variant="outline" action={setPrimaryAddressAction.bind(null, a.id)} success="Primary address updated.">
                        Make primary
                      </ActionButton>
                    )}
                    <ActionButton size="sm" variant="ghost" action={deleteAddressAction.bind(null, a.id)} confirm={`Remove the address "${a.label}"?`} success="Address removed.">
                      Remove
                    </ActionButton>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <details className="rounded-2xl border bg-card p-5 shadow-sm" open={addresses.length === 0}>
            <summary className="cursor-pointer font-medium">Add an address</summary>
            <div className="mt-4">
              <AddressForm cities={cities} />
            </div>
          </details>
        </CardContent>
      </Card>
    </>
  );
}
