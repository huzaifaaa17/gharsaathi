import { Suspense } from "react";
import { DashboardLoading } from "@/components/shared/page-loading";
import { requireRole } from "@/lib/auth/session";
import { RoleGate } from "@/components/shared/role-gate";
import { DashboardShell } from "@/components/shared/dashboard-shell";
import type { NavItem } from "@/components/shared/dashboard-nav";
import { getAdminStats } from "@/features/admin/queries";

/**
 * Admin area. RoleGate redirects anyone without the admin role (checked on the
 * server from user_roles, never from the client); every query and action below
 * checks again, and the database refuses admin RPCs to non-admins.
 */
export default function AdminLayout({ children }: LayoutProps<"/[lang]/admin">) {
  return (
    <Suspense fallback={<DashboardLoading />}>
      <RoleGate allowed={["admin"]} requireOnboarding={false}>
        <AdminShell>{children}</AdminShell>
      </RoleGate>
    </Suspense>
  );
}

async function AdminShell({ children }: { children: React.ReactNode }) {
  const [user, s] = await Promise.all([requireRole(["admin"]), getAdminStats()]);
  const nav: NavItem[] = [
    { href: "/admin", label: "Overview", icon: "overview" },
    { href: "/admin/verifications/identity", label: "Identity (CNIC)", icon: "identity", badge: s.pendingIdentity },
    { href: "/admin/verifications/credentials", label: "Professional credentials", icon: "credentials", badge: s.pendingCredentials },
    { href: "/admin/verifications/police", label: "Police verification", icon: "police", badge: s.pendingPolice },
    { href: "/admin/users", label: "Users & suspensions", icon: "users" },
    { href: "/admin/listings", label: "Listings", icon: "listings" },
    { href: "/admin/services", label: "Services", icon: "services" },
    { href: "/admin/bookings", label: "Bookings", icon: "bookings", badge: s.disputedPayments },
    { href: "/admin/reports", label: "Reports & complaints", icon: "reports", badge: s.openReports },
    { href: "/admin/reviews", label: "Reviews", icon: "reviews" },
    { href: "/admin/audit", label: "Audit log", icon: "audit" },
  ];
  return (
    <DashboardShell title="Admin" nav={nav} user={{ name: user.displayName, subtitle: "Administrator" }}>
      {children}
    </DashboardShell>
  );
}
