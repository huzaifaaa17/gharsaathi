import type { Metadata } from "next";
import { BookingDetailView } from "@/features/bookings/components/booking-detail";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";

export const metadata: Metadata = { title: "Booking" };

export default function ProviderBookingPage(props: PageProps<"/[lang]/provider/bookings/[bookingId]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <ProviderBookingPageContent {...props} />
    </Suspense>
  );
}

async function ProviderBookingPageContent({ params }: PageProps<"/[lang]/provider/bookings/[bookingId]">) {
  const { bookingId } = await params;
  return <BookingDetailView bookingId={bookingId} role="provider" />;
}
