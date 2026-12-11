import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { requireRole } from "@/lib/auth/session";
import { VerificationStatusCard } from "@/features/verification/components/verification-status-card";
import { getMyVerification } from "@/features/verification/queries";
import { bookingCounts, listMyBookings } from "@/features/bookings/queries";
import { BookingList } from "@/features/bookings/components/booking-list";
import { SECTIONS, SECTION_SLUGS } from "@/features/marketplace/search";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";

export const metadata: Metadata = { title: "Customer dashboard" };

export default function CustomerHomePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <CustomerHomePageContent />
    </Suspense>
  );
}

async function CustomerHomePageContent() {
  const user = await requireRole(["customer"]);
  const [verification, counts, upcoming, requests] = await Promise.all([
    getMyVerification(),
    bookingCounts("customer"),
    listMyBookings("customer", "upcoming"),
    listMyBookings("customer", "requests"),
  ]);
  return (
    <>
      <PageHeader
        title={`Welcome, ${user.displayName}`}
        actions={
          <Link href="/find" className={buttonVariants()}>
            Find help
          </Link>
        }
      />
      {verification.status !== "verified" && <VerificationStatusCard verification={verification} showAction />}

      <nav aria-label="Marketplace sections">
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {SECTION_SLUGS.map((s) => (
            <li key={s}>
              <Link
                href={`/find/${s}`}
                className="flex h-full flex-col gap-1 rounded-2xl border bg-card p-5 shadow-sm transition-colors hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                <span className="font-semibold text-primary">{SECTIONS[s].title}</span>
                <span className="text-sm text-muted-foreground">{SECTIONS[s].description}</span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <section aria-labelledby="pending-heading" className="flex flex-col gap-3">
        <h2 id="pending-heading" className="text-xl font-semibold">
          Waiting for an answer {counts.requests > 0 && <span className="text-muted-foreground">({counts.requests})</span>}
        </h2>
        <BookingList bookings={requests.slice(0, 5)} basePath="/customer/bookings" userId={user.id} emptyTitle="No open requests" emptyText="Requests you send appear here until the provider answers (within 48 hours)." />
      </section>
      <section aria-labelledby="upcoming-heading" className="flex flex-col gap-3">
        <h2 id="upcoming-heading" className="text-xl font-semibold">
          Upcoming
        </h2>
        <BookingList bookings={upcoming.slice(0, 5)} basePath="/customer/bookings" userId={user.id} emptyTitle="Nothing scheduled" emptyText="Confirmed bookings and active agreements appear here." />
      </section>
    </>
  );
}
