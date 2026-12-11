import type { Metadata } from "next";
import { BookingDetailView } from "@/features/bookings/components/booking-detail";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";

export const metadata: Metadata = { title: "Booking" };

export default function CustomerBookingPage(props: PageProps<"/[lang]/customer/bookings/[bookingId]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <CustomerBookingPageContent {...props} />
    </Suspense>
  );
}

async function CustomerBookingPageContent({ params }: PageProps<"/[lang]/customer/bookings/[bookingId]">) {
  const { bookingId } = await params;
  return <BookingDetailView bookingId={bookingId} role="customer" />;
}
