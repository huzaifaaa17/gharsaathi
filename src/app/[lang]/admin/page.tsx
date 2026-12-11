import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { buttonVariants } from "@/components/ui/button";
import { AuditTable, Section, StatCard } from "@/features/admin/components/admin-ui";
import { getAdminStats, recentAudit } from "@/features/admin/queries";

export const metadata: Metadata = { title: "Admin dashboard" };

export default function AdminHomePage() {
  return (
    <>
      <PageHeader title="Admin dashboard" description="Platform figures, verification queues and recent admin actions." />
      <Suspense fallback={<PageLoading />}>
        <Overview />
      </Suspense>
    </>
  );
}

async function Overview() {
  const [s, audit] = await Promise.all([getAdminStats(), recentAudit(8)]);
  return (
    <>
      <section aria-labelledby="queues" className="flex flex-col gap-3">
        <h2 id="queues" className="text-lg font-semibold">
          Waiting for review <span className="text-muted-foreground">({s.pendingTotal})</span>
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard label="Identity (CNIC) submissions" value={s.pendingIdentity} href="/admin/verifications/identity" tone="warn" />
          <StatCard label="Professional credentials" value={s.pendingCredentials} href="/admin/verifications/credentials" tone="warn" />
          <StatCard label="Police certificates" value={s.pendingPolice} href="/admin/verifications/police" tone="warn" />
          <StatCard label="Open reports & complaints" value={s.openReports} href="/admin/reports" tone="warn" />
        </div>
      </section>

      <section aria-labelledby="people" className="flex flex-col gap-3">
        <h2 id="people" className="text-lg font-semibold">People</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <StatCard label="Total users" value={s.users} href="/admin/users" hint={`${s.suspendedUsers} suspended`} />
          <StatCard label="Customers" value={s.byRole.customer} href="/admin/users?role=customer" />
          <StatCard label="House helpers" value={s.byRole.house_helper} href="/admin/users?role=house_helper" />
          <StatCard label="Nurses" value={s.byRole.nurse} href="/admin/users?role=nurse" />
          <StatCard label="Physiotherapists" value={s.byRole.physiotherapist} href="/admin/users?role=physiotherapist" />
          <StatCard label="Suspended accounts" value={s.suspendedUsers} href="/admin/users?status=suspended" />
        </div>
        <p className="text-xs text-muted-foreground">One account can hold several roles, so role counts can add up to more than the total.</p>
      </section>

      <section aria-labelledby="activity" className="flex flex-col gap-3">
        <h2 id="activity" className="text-lg font-semibold">Marketplace</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <StatCard label="Bookings (all time)" value={s.bookingsTotal} href="/admin/bookings" hint={`${s.bookingsByStatus.pending ?? 0} pending · ${s.bookingsByStatus.confirmed ?? 0} accepted`} />
          <StatCard label="Active employment agreements" value={s.activeEmployment} href="/admin/bookings?kind=employment&status=confirmed" hint="Part-time, permanent and live-in, currently running" />
          <StatCard label="Disputed payments" value={s.disputedPayments} href="/admin/bookings?payment=disputed" tone="warn" />
          <StatCard label="Listed providers" value={s.listedProviders} href="/admin/listings?state=listed" />
          <StatCard label="Blocked listings" value={s.blockedListings} href="/admin/listings?state=blocked" />
          <StatCard label="Active services" value={s.activeServices} href="/admin/services?state=active" />
        </div>
      </section>

      <Section
        title="Recent admin actions"
        action={
          <Link href="/admin/audit" className={buttonVariants({ variant: "outline", size: "sm" })}>
            Full audit log
          </Link>
        }
      >
        <AuditTable rows={audit} />
      </Section>
    </>
  );
}
