import { Suspense } from "react";
import { DashboardLoading } from "@/components/shared/page-loading";
import { RoleGate } from "@/components/shared/role-gate";
import { DashboardShell } from "@/components/shared/dashboard-shell";
import type { NavItem } from "@/components/shared/dashboard-nav";
import { requireRole } from "@/lib/auth/session";
import { PROVIDER_ROLES, isProviderRole, type AppRole } from "@/lib/auth/roles";

const PROVIDER_TITLES: Partial<Record<AppRole, string>> = { house_helper: "House helper", nurse: "Nurse", physiotherapist: "Physiotherapist" };
import { bookingCounts } from "@/features/bookings/queries";
import { totalUnread } from "@/features/messaging/queries";

export default function ProviderLayout({ children }: LayoutProps<"/[lang]/provider">) {
  return (
    <Suspense fallback={<DashboardLoading />}>
      <RoleGate allowed={["house_helper", "nurse", "physiotherapist"]}>
        <ProviderShell>{children}</ProviderShell>
      </RoleGate>
    </Suspense>
  );
}

async function ProviderShell({ children }: { children: React.ReactNode }) {
  const user = await requireRole(PROVIDER_ROLES);
  const [counts, unread] = await Promise.all([bookingCounts("provider"), totalUnread()]);
  const healthcare = user.roles.includes("nurse") || user.roles.includes("physiotherapist");
  const nav: NavItem[] = [
    { href: "/provider", label: "Overview", icon: "overview" },
    { href: "/provider/profile", label: "Profile", icon: "profile" },
    { href: "/provider/services", label: "Services & rates", icon: "services" },
    { href: "/provider/availability", label: "Availability", icon: "availability" },
    { href: "/provider/bookings", label: healthcare ? "Appointments" : "Bookings", icon: "bookings", badge: counts.requests + counts.proposals },
    ...(user.roles.includes("house_helper") ? [{ href: "/provider/jobs", label: "Live-in & permanent jobs", icon: "jobs" } as NavItem] : []),
    { href: "/messages", label: "Messages", icon: "messages", badge: unread },
    { href: "/provider/reviews", label: "Reviews", icon: "reviews" },
    { href: "/notifications", label: "Notifications", icon: "notifications" },
    ...(healthcare ? [{ href: "/account/credentials", label: "Qualifications", icon: "credentials" } as NavItem] : []),
    { href: "/account/verification", label: "Identity (CNIC)", icon: "identity" },
    { href: "/account/police", label: "Police verification", icon: "police" },
    { href: "/account/safety", label: "Safety & reports", icon: "safety" },
  ];
  const roleNames = user.roles.filter(isProviderRole).map((r) => PROVIDER_TITLES[r]);
  const title = roleNames.length === 1 ? `${roleNames[0]} dashboard` : "Provider dashboard";
  return (
    <DashboardShell title={title} nav={nav} user={{ name: user.displayName, subtitle: roleNames.join(" · ") }}>
      {children}
    </DashboardShell>
  );
}
