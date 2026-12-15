import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageLoading } from "@/components/shared/page-loading";
import { VerificationStatusCard } from "@/features/verification/components/verification-status-card";
import { getMyVerification } from "@/features/verification/queries";
import { getMyOnboarding } from "@/features/onboarding/queries";
import { dashboardPathFor } from "@/lib/auth/redirects";
import { ROLE_HOME, type AppRole } from "@/lib/auth/roles";
import { getDictionary, type Dictionary } from "@/lib/i18n/dictionaries";
import { t } from "@/lib/i18n/interpolate";

export const metadata: Metadata = { title: "Dashboard" };

/**
 * Post-login router. Sends users to onboarding until it is submitted, then to
 * their only dashboard; users with several dashboards choose here.
 */
export default async function DashboardPage({ searchParams }: PageProps<"/[lang]/dashboard">) {
  const dict = await getDictionary();
  return (
    <Suspense fallback={<PageLoading />}>
      <Dashboard dict={dict} searchParams={searchParams} />
    </Suspense>
  );
}

async function Dashboard({
  dict,
  searchParams,
}: {
  dict: Dictionary;
  searchParams: PageProps<"/[lang]/dashboard">["searchParams"];
}) {
  const [{ user, onboarding }, { error, notice }] = await Promise.all([getMyOnboarding(), searchParams]);

  const destination = dashboardPathFor(user.roles, onboarding.complete);
  // Show "forbidden" and notices here instead of bouncing straight on.
  if (destination !== "/dashboard" && error !== "forbidden" && notice !== "password-updated") redirect(destination);

  const verification = await getMyVerification();
  const homes = new Map<string, AppRole>();
  for (const role of user.roles) if (!homes.has(ROLE_HOME[role])) homes.set(ROLE_HOME[role], role);

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 sm:py-10">
      <h1 className="text-2xl sm:text-3xl font-bold text-primary">{t(dict.dashboard.welcome, { name: user.displayName })}</h1>

      {error === "forbidden" && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{dict.errors.forbidden}</AlertDescription>
        </Alert>
      )}
      {notice === "password-updated" && (
        <Alert role="status">
          <AlertDescription>{dict.auth.notices["password-updated"]}</AlertDescription>
        </Alert>
      )}

      {user.roles.some((r) => r !== "admin") && <VerificationStatusCard verification={verification} showAction />}

      <section aria-labelledby="roles-heading" className="flex flex-col gap-3">
        <h2 id="roles-heading" className="text-xl font-semibold">
          {dict.dashboard.rolesLabel}
        </h2>
        <div className="flex flex-wrap gap-2">
          {user.roles.map((role) => (
            <Badge key={role} variant="secondary" className="text-sm">
              {dict.roles[role]}
            </Badge>
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {[...homes].map(([href, role]) => (
            <Link key={href} href={onboarding.complete || role === "admin" ? href : "/onboarding"} className="rounded-xl focus-visible:outline-none">
              <Card className="h-full transition-colors hover:bg-accent">
                <CardHeader>
                  <CardTitle>{dict.roles[role]}</CardTitle>
                  <CardDescription>{href}</CardDescription>
                </CardHeader>
              </Card>
            </Link>
          ))}
        </div>
      </section>
    </div>
  );
}
