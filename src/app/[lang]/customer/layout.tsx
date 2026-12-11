import { Suspense } from "react";
import { DashboardLoading } from "@/components/shared/page-loading";
import { requireRole } from "@/lib/auth/session";
import { RoleGate } from "@/components/shared/role-gate";
import { DashboardShell } from "@/components/shared/dashboard-shell";
import type { NavItem } from "@/components/shared/dashboard-nav";
import { bookingCounts } from "@/features/bookings/queries";
import { totalUnread } from "@/features/messaging/queries";

export default function CustomerLayout({ children }: LayoutProps<"/[lang]/customer">) {
  return (
    <Suspense fallback={<DashboardLoading />}>
      <RoleGate allowed={["customer"]}>
        <CustomerShell>{children}</CustomerShell>
      </RoleGate>
    </Suspense>
  );
}

async function CustomerShell({ children }: { children: React.ReactNode }) {
  const [user, counts, unread] = await Promise.all([requireRole(["customer"]), bookingCounts("customer"), totalUnread()]);
  const nav: NavItem[] = [
    { href: "/customer", label: "Overview", icon: "overview" },
    { href: "/find", label: "Find help", icon: "search" },
    { href: "/customer/bookings", label: "Bookings", icon: "bookings", badge: counts.proposals },
    { href: "/customer/jobs", label: "Live-in & permanent jobs", icon: "jobs" },
    { href: "/messages", label: "Messages", icon: "messages", badge: unread },
    { href: "/customer/favourites", label: "Favourites", icon: "favourites" },
    { href: "/customer/reviews", label: "Reviews", icon: "reviews" },
    { href: "/notifications", label: "Notifications", icon: "notifications" },
    { href: "/account/safety", label: "Safety & reports", icon: "safety" },
    { href: "/customer/profile", label: "Profile & addresses", icon: "profile" },
    { href: "/account/verification", label: "Identity (CNIC)", icon: "identity" },
  ];
  return (
    <DashboardShell title="Customer dashboard" nav={nav} user={{ name: user.displayName, subtitle: "Customer" }}>
      {children}
    </DashboardShell>
  );
}
