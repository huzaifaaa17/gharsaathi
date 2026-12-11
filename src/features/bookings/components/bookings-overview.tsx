import Link from "next/link";
import { cn } from "@/lib/utils";
import { requireUser } from "@/lib/auth/session";
import { listMyBookings, bookingCounts, type BookingScope } from "../queries";
import type { BookingRole } from "../status";
import { BookingList } from "./booking-list";

const TABS: { scope: BookingScope; label: string }[] = [
  { scope: "requests", label: "Requests" },
  { scope: "upcoming", label: "Upcoming" },
  { scope: "past", label: "Past" },
  { scope: "all", label: "All" },
];

export const parseScope = (v: string | string[] | undefined): BookingScope => {
  const s = Array.isArray(v) ? v[0] : v;
  return TABS.some((t) => t.scope === s) ? (s as BookingScope) : "upcoming";
};

const EMPTY: Record<BookingRole, Record<BookingScope, string>> = {
  provider: {
    requests: "New requests from customers appear here. You have 48 hours to answer each one.",
    upcoming: "Confirmed bookings and active agreements appear here.",
    past: "Completed, cancelled and declined bookings appear here.",
    all: "You have no bookings yet.",
  },
  customer: {
    requests: "Requests you sent that are waiting for the provider's answer.",
    upcoming: "Confirmed bookings and active agreements appear here.",
    past: "Completed, cancelled and declined bookings appear here.",
    all: "Find a provider in the marketplace to make your first booking.",
  },
};

/** Tabbed booking list shared by the customer and provider dashboards. */
export async function BookingsOverview({ role, scope }: { role: BookingRole; scope: BookingScope }) {
  const user = await requireUser();
  const [bookings, counts] = await Promise.all([listMyBookings(role, scope), bookingCounts(role)]);
  const base = `/${role}/bookings`;
  return (
    <div className="flex flex-col gap-4">
      <nav aria-label="Booking lists" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <ul className="flex gap-1 border-b">
          {TABS.map((t) => {
            const active = t.scope === scope;
            const count = t.scope === "requests" ? counts.requests + counts.proposals : t.scope === "upcoming" ? counts.upcoming : 0;
            return (
              <li key={t.scope}>
                <Link
                  href={`${base}?tab=${t.scope}`}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "-mb-px flex min-h-11 items-center gap-2 border-b-2 px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                    active ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground",
                  )}
                >
                  {t.label}
                  {count > 0 && <span className="rounded-full bg-muted px-2 text-xs text-foreground">{count}</span>}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <BookingList
        bookings={bookings}
        basePath={base}
        userId={user.id}
        emptyTitle={scope === "requests" ? "No open requests" : scope === "upcoming" ? "Nothing upcoming" : scope === "past" ? "No past bookings" : "No bookings yet"}
        emptyText={EMPTY[role][scope]}
      />
    </div>
  );
}
