import type { Metadata } from "next";
import Link from "next/link";
import { BadgeCheck, CircleAlert, CircleDashed, Clock } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ActionButton } from "@/components/shared/action-button";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { requireRole } from "@/lib/auth/session";
import { PROVIDER_ROLES } from "@/lib/auth/roles";
import { getMyVerification } from "@/features/verification/queries";
import { getMyPoliceVerification } from "@/features/police/queries";
import { POLICE_VIEW_LABELS, policeView } from "@/features/police/status";
import { getMyCredentials } from "@/features/credentials/queries";
import { REQUIRED_CREDENTIALS, singleCredentialState } from "@/features/onboarding/status";
import { todayInKarachi } from "@/features/onboarding/queries";
import { getMyProviderProfile } from "@/features/profile/queries";
import { setListedAction } from "@/features/profile/actions";
import { getMyServices } from "@/features/services/queries";
import { getMyAvailability } from "@/features/availability/queries";
import { bookingCounts, listMyBookings } from "@/features/bookings/queries";
import { BookingList } from "@/features/bookings/components/booking-list";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";

export const metadata: Metadata = { title: "Provider dashboard" };

type Tone = "done" | "todo" | "wait" | "problem";
const ICON = { done: BadgeCheck, todo: CircleDashed, wait: Clock, problem: CircleAlert } as const;

function StatusRow({ label, value, tone, href, action }: { label: string; value: string; tone: Tone; href: string; action: string }) {
  const Icon = ICON[tone];
  return (
    <li className="flex flex-wrap items-center gap-3 py-3">
      <Icon aria-hidden className={tone === "done" ? "size-5 text-primary" : tone === "problem" ? "size-5 text-destructive" : "size-5 text-muted-foreground"} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{label}</span>
        <span className="text-sm text-muted-foreground">{value}</span>
      </div>
      {tone !== "done" && (
        <Link href={href} className={buttonVariants({ variant: "outline", size: "sm" })}>
          {action}
        </Link>
      )}
    </li>
  );
}

export default function ProviderHomePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <ProviderHomePageContent />
    </Suspense>
  );
}

async function ProviderHomePageContent() {
  const user = await requireRole(PROVIDER_ROLES);
  const today = todayInKarachi();
  const [verification, police, credentials, profile, services, slots, counts, upcoming] = await Promise.all([
    getMyVerification(),
    getMyPoliceVerification(),
    getMyCredentials(),
    getMyProviderProfile(),
    getMyServices(),
    getMyAvailability(),
    bookingCounts("provider"),
    listMyBookings("provider", "upcoming"),
  ]);

  const identityDone = verification.status === "verified";
  const identityTone: Tone = identityDone ? "done" : verification.status === "pending" ? "wait" : verification.status === "not_submitted" ? "todo" : "problem";
  const pView = policeView(police, today);
  const policeTone: Tone = pView === "completed" ? "done" : pView === "rejected" || pView === "expired" ? "problem" : pView === "none" ? "todo" : "wait";

  const summaries = credentials.map((c) => ({ type: c.type, status: c.status, expiresOn: c.expiresOn }));
  const healthcareRoles = user.roles.filter((r): r is "nurse" | "physiotherapist" => r === "nurse" || r === "physiotherapist");
  const credentialRows = healthcareRoles.map((role) => {
    const states = (REQUIRED_CREDENTIALS[role] ?? []).map((t) => singleCredentialState(t, summaries, today));
    const tone: Tone = states.every((s) => s === "done") ? "done" : states.includes("action_needed") ? "problem" : states.includes("in_review") ? "wait" : "todo";
    const value =
      tone === "done" ? "Approved. You can offer these services." : tone === "wait" ? "In review by GharSaathi staff." : tone === "problem" ? "Action needed on a credential." : "Not submitted yet.";
    return { role, tone, value };
  });

  const activeServices = services.filter((s) => s.isActive).length;
  const listed = profile?.isListed ?? false;
  const checklist = [
    { done: !!profile?.headline, text: "Add a headline and experience on your profile", href: "/provider/profile" },
    { done: activeServices > 0, text: "Add at least one service with your rates", href: "/provider/services" },
    { done: slots.length > 0, text: "Set your weekly working hours", href: "/provider/availability" },
  ].filter((c) => !c.done);

  return (
    <>
      <PageHeader title={`Welcome, ${user.displayName}`} description="Your verification, listing and upcoming work at a glance." />

      {counts.requests + counts.proposals > 0 && (
        <Alert role="status">
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>
              {counts.requests > 0 && `${counts.requests} new request${counts.requests > 1 ? "s" : ""} waiting for your answer. `}
              {counts.proposals > 0 && `${counts.proposals} change${counts.proposals > 1 ? "s" : ""} proposed by customers.`}
            </span>
            <Link href="/provider/bookings?tab=requests" className={buttonVariants({ size: "sm" })}>
              Review requests
            </Link>
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Verification</CardTitle>
            <CardDescription>Customers see only these outcomes. Your documents are never shown.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              <StatusRow
                label="Identity (CNIC)"
                tone={identityTone}
                value={identityDone ? "Verified by GharSaathi staff" : verification.status === "pending" ? "In review" : verification.status === "not_submitted" ? "Not submitted" : "Needs attention"}
                href="/account/verification"
                action={verification.status === "not_submitted" ? "Submit" : "View"}
              />
              {credentialRows.map((r) => (
                <StatusRow
                  key={r.role}
                  label={r.role === "nurse" ? "Nursing qualification & registration" : "Physiotherapy qualification"}
                  tone={r.tone}
                  value={r.value}
                  href="/account/credentials"
                  action="Manage"
                />
              ))}
              <StatusRow label="Police verification (optional)" tone={policeTone} value={POLICE_VIEW_LABELS[pView]} href="/account/police" action="View" />
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              Public listing <Badge variant={listed ? "default" : "secondary"}>{listed ? "Visible" : "Hidden"}</Badge>
            </CardTitle>
            <CardDescription>
              {listed
                ? "Customers can find your profile in the marketplace."
                : identityDone
                  ? "Your profile is hidden. Show it when you are ready to take work."
                  : "Your profile can be shown only after your identity is verified."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {checklist.length > 0 && (
              <ul className="flex flex-col gap-2 text-sm">
                {checklist.map((c) => (
                  <li key={c.href} className="flex items-center gap-2">
                    <CircleDashed aria-hidden className="size-4 text-muted-foreground" />
                    <Link href={c.href} className="text-primary underline-offset-4 hover:underline">
                      {c.text}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-2">
              {listed ? (
                <ActionButton variant="outline" action={setListedAction.bind(null, false)} success="Your profile is now hidden.">
                  Hide my profile
                </ActionButton>
              ) : (
                identityDone && (
                  <ActionButton action={setListedAction.bind(null, true)} success="Your profile is now visible to customers.">
                    Show my profile
                  </ActionButton>
                )
              )}
              {listed && (
                <Link href={`/providers/${user.id}`} className={buttonVariants({ variant: "ghost" })}>
                  View public profile
                </Link>
              )}
            </div>
            <dl className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-lg bg-muted p-3">
                <dt className="text-xs text-muted-foreground">Active services</dt>
                <dd className="text-xl font-semibold">{activeServices}</dd>
              </div>
              <div className="rounded-lg bg-muted p-3">
                <dt className="text-xs text-muted-foreground">Upcoming</dt>
                <dd className="text-xl font-semibold">{counts.upcoming}</dd>
              </div>
              <div className="rounded-lg bg-muted p-3">
                <dt className="text-xs text-muted-foreground">Rating</dt>
                <dd className="text-xl font-semibold">{profile?.ratingCount ? profile.ratingAvg.toFixed(1) : "–"}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>
      </div>

      <section aria-labelledby="upcoming-heading" className="flex flex-col gap-3">
        <h2 id="upcoming-heading" className="text-xl font-semibold">
          Upcoming
        </h2>
        <BookingList bookings={upcoming.slice(0, 5)} basePath="/provider/bookings" userId={user.id} emptyTitle="Nothing scheduled" emptyText="Confirmed bookings and agreements appear here." />
      </section>
    </>
  );
}
