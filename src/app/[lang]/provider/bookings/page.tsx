import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { BookingsOverview, parseScope } from "@/features/bookings/components/bookings-overview";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";

export const metadata: Metadata = { title: "Bookings and appointments" };

export default function ProviderBookingsPage(props: PageProps<"/[lang]/provider/bookings">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <ProviderBookingsPageContent {...props} />
    </Suspense>
  );
}

async function ProviderBookingsPageContent({ searchParams }: PageProps<"/[lang]/provider/bookings">) {
  const { tab } = await searchParams;
  return (
    <>
      <PageHeader title="Bookings and appointments" description="Accept or decline requests, manage schedule changes and mark work as completed." />
      <BookingsOverview role="provider" scope={parseScope(tab)} />
    </>
  );
}
