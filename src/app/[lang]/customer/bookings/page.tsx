import type { Metadata } from "next";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { BookingsOverview, parseScope } from "@/features/bookings/components/bookings-overview";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";

export const metadata: Metadata = { title: "My bookings" };

export default function CustomerBookingsPage(props: PageProps<"/[lang]/customer/bookings">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <CustomerBookingsPageContent {...props} />
    </Suspense>
  );
}

async function CustomerBookingsPageContent({ searchParams }: PageProps<"/[lang]/customer/bookings">) {
  const { tab } = await searchParams;
  return (
    <>
      <PageHeader title="My bookings" description="Requests, confirmed bookings, live-in and permanent agreements." />
      <BookingsOverview role="customer" scope={parseScope(tab)} />
    </>
  );
}
