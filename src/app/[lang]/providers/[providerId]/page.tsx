import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MapPin } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageLoading } from "@/components/shared/page-loading";
import { UserAvatar } from "@/components/shared/user-avatar";
import { getCurrentUser } from "@/lib/auth/session";
import { formatKarachi } from "@/lib/i18n/format";
import { earliestBookableStart, formatDuration } from "@/lib/time";
import { ENGAGEMENT_LABELS, formatRate } from "@/features/services/labels";
import { getProviderAccountStatus, getPublicProvider, isFavourite, type PublicProvider } from "@/features/marketplace/queries";
import { AccountStatusBadge } from "@/components/shared/account-status-badge";
import { Stars, VerificationBadges } from "@/features/marketplace/components/verification-badges";
import { AvailabilityCalendar } from "@/features/marketplace/components/availability-calendar";
import { ApprovedCredentials } from "@/features/credentials/components/approved-credentials";
import { getSpecialties } from "@/features/credentials/queries";
import { getMyVerification } from "@/features/verification/queries";
import { getMyAddresses } from "@/features/profile/queries";
import { FavouriteButton } from "@/features/favourites/components/favourite-button";
import { MessageButton } from "@/features/messaging/components/message-button";
import { BookingRequestPanel, type Viewer } from "@/features/bookings/components/booking-request-panel";
import { WeeklyHours } from "@/features/availability/components/availability-editor";
import { getContactState } from "@/features/safety/queries";
import { BlockUserButton, ReportDialog } from "@/features/safety/components/safety-actions";
import { SafetyNotice } from "@/features/safety/components/emergency-contacts";
import { ProviderReply } from "@/features/reviews/components/review-parts";

type Params = PageProps<"/[lang]/providers/[providerId]">["params"];

export const metadata: Metadata = { title: "Provider profile" };

export default function ProviderPublicPage({ params }: PageProps<"/[lang]/providers/[providerId]">) {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-5 sm:py-8">
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href="/find" className="text-primary underline-offset-4 hover:underline">
          ← Find help
        </Link>
      </nav>
      <Suspense fallback={<PageLoading />}>
        <Profile params={params} />
      </Suspense>
    </div>
  );
}

/** Decides what the booking panel shows. The database re-checks all of it. */
async function viewerFor(providerId: string): Promise<{ viewer: Viewer; userId: string | null }> {
  const user = await getCurrentUser();
  if (!user) return { viewer: { kind: "guest" }, userId: null };
  if (user.id === providerId) return { viewer: { kind: "self" }, userId: user.id };
  if (!user.roles.includes("customer")) return { viewer: { kind: "not_customer" }, userId: user.id };
  const verification = await getMyVerification();
  if (verification.status !== "verified") return { viewer: { kind: "unverified" }, userId: user.id };
  const addresses = await getMyAddresses();
  return {
    viewer: { kind: "customer", addresses: addresses.map((a) => ({ id: a.id, label: a.label, areaName: a.areaName, cityName: a.cityName })) },
    userId: user.id,
  };
}

async function Profile({ params }: { params: Params }) {
  const { providerId } = await params;
  const p = await getPublicProvider(providerId);
  if (!p) {
    const status = await getProviderAccountStatus(providerId);
    if (!status) notFound();
    return <UnavailableProvider status={status} />;
  }
  const [{ viewer, userId }, specialties, contact] = await Promise.all([viewerFor(p.id), getSpecialties(), getContactState(p.id)]);
  const firstName = p.name.split(" ")[0];
  const saved = viewer.kind === "customer" || viewer.kind === "unverified" ? await isFavourite(p.id, userId) : false;
  const qualified = p.badges.verifiedCredentials.length > 0;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="flex min-w-0 flex-col gap-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-start">
          <UserAvatar name={p.name} url={p.avatarUrl} size="lg" />
          <div className="flex min-w-0 flex-1 flex-col gap-2">
            <h1 className="text-2xl font-bold text-primary sm:text-3xl">{p.name}</h1>
            <p className="text-lg">{p.headline}</p>
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              {(p.areaName || p.cityName) && (
                <span className="flex items-center gap-1">
                  <MapPin aria-hidden className="size-4" />
                  {[p.areaName, p.cityName].filter(Boolean).join(", ")}
                </span>
              )}
              <span>{p.yearsExperience} years experience</span>
              {p.languages.length > 0 && <span>Speaks {p.languages.join(", ")}</span>}
            </p>
            <Stars avg={p.ratingAvg} count={p.ratingCount} />
            <VerificationBadges identityVerified={p.badges.identityVerified} policeVerified={p.badges.policeVerified} qualified={qualified} size="md" />
            {(p.acceptsLiveIn || p.acceptsPermanent) && (
              <div className="flex flex-wrap gap-2">
                {p.acceptsPermanent && <Badge variant="secondary">Open to permanent work</Badge>}
                {p.acceptsLiveIn && <Badge variant="secondary">Open to live-in work</Badge>}
              </div>
            )}
            {userId && viewer.kind !== "self" && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {(viewer.kind === "customer" || viewer.kind === "unverified") && <FavouriteButton providerId={p.id} saved={saved} />}
                {contact.canContact && <MessageButton userId={p.id} />}
                <ReportDialog subject={{ reportedUserId: p.id }} label="Report" title={`Report ${firstName}`} />
                <BlockUserButton userId={p.id} name={firstName} blocked={contact.iBlocked} />
              </div>
            )}
          </div>
        </header>

        {p.bio && (
          <section aria-labelledby="about-heading" className="flex flex-col gap-2">
            <h2 id="about-heading" className="text-xl font-semibold">
              About
            </h2>
            <p className="whitespace-pre-line">{p.bio}</p>
          </section>
        )}

        <Services p={p} />

        {(qualified || p.credentials.length > 0) && (
          <section aria-labelledby="cred-heading" className="flex flex-col gap-3">
            <h2 id="cred-heading" className="text-xl font-semibold">
              Approved qualifications
            </h2>
            <p className="text-sm text-muted-foreground">Checked by hand by GharSaathi staff. Registration numbers and documents are kept private.</p>
            <ApprovedCredentials credentials={p.credentials} specialties={specialties} />
          </section>
        )}

        <section aria-labelledby="avail-heading" className="flex flex-col gap-3">
          <h2 id="avail-heading" className="text-xl font-semibold">
            Availability
          </h2>
          <div className="grid gap-6 xl:grid-cols-2">
            <div className="flex flex-col gap-2">
              <h3 className="font-medium">Usual weekly hours</h3>
              <WeeklyHours slots={p.weekly.map((w, i) => ({ id: String(i), ...w }))} editable={false} />
            </div>
            <div className="flex flex-col gap-2">
              <h3 className="font-medium">Next two weeks</h3>
              <AvailabilityCalendar providerId={p.id} weekly={p.weekly} />
            </div>
          </div>
        </section>

        <section aria-labelledby="reviews-heading" className="flex flex-col gap-3">
          <h2 id="reviews-heading" className="text-xl font-semibold">
            Reviews
          </h2>
          {p.reviews.length === 0 ? (
            <p className="text-sm text-muted-foreground">No reviews yet. Only customers with a completed booking can leave one.</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {p.reviews.map((r) => (
                <li key={r.id} className="flex flex-col gap-2 rounded-2xl border bg-card p-5 shadow-sm">
                  <Stars avg={r.rating} count={1} />
                  {r.comment && <p>{r.comment}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm text-muted-foreground">Verified booking · {formatKarachi(r.createdAt, "MMM yyyy")}</p>
                    {userId && userId !== p.id && <ReportDialog subject={{ reviewId: r.id }} label="Report review" title="Report a review" defaultReason="inappropriate_content" />}
                  </div>
                  {r.reply && <ProviderReply reply={r.reply} repliedAt={r.repliedAt} name={firstName} />}
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <aside className="lg:sticky lg:top-20 lg:self-start">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Request a booking</CardTitle>
            <CardDescription>Nothing is charged here. {firstName} has 48 hours to accept.</CardDescription>
          </CardHeader>
          <CardContent>
            {!contact.canContact ? (
              <p role="status" className="rounded-xl bg-muted p-4">
                {contact.iBlocked ? `You blocked ${firstName}. Unblock them to send a booking request.` : `You cannot book ${firstName}.`}
              </p>
            ) : (
            <BookingRequestPanel
              providerName={p.name}
              viewer={viewer}
              minStart={earliestBookableStart()}
              services={p.services.map((s) => ({
                id: s.id,
                title: s.title,
                categoryName: s.categoryName,
                engagementType: s.engagementType,
                pricingUnit: s.pricingUnit,
                pricePkr: s.pricePkr,
                sessionMinutes: s.sessionMinutes,
                packageSessions: s.packageSessions,
              }))}
            />
            )}
          </CardContent>
        </Card>
        <SafetyNotice className="mt-4" />
      </aside>
    </div>
  );
}

function Services({ p }: { p: PublicProvider }) {
  return (
    <section aria-labelledby="services-heading" className="flex flex-col gap-3">
      <h2 id="services-heading" className="text-xl font-semibold">
        Services and rates
      </h2>
      {p.services.length === 0 ? (
        <p className="text-sm text-muted-foreground">No services available right now.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {p.services.map((s) => (
            <li key={s.id} className="flex flex-col gap-1 rounded-2xl border bg-card p-5 shadow-sm">
              <p className="font-medium">{s.title}</p>
              <p className="text-sm text-muted-foreground">
                {s.categoryName} · {ENGAGEMENT_LABELS[s.engagementType]}
              </p>
              <p className="font-semibold">{formatRate(s.pricePkr, s.pricingUnit, s.packageSessions)}</p>
              {s.sessionMinutes && <p className="text-sm text-muted-foreground">{formatDuration(s.sessionMinutes)} per session</p>}
              {s.description && <p className="text-sm">{s.description}</p>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** A provider who was suspended or deleted: say so instead of "page not found". */
function UnavailableProvider({ status }: { status: "suspended" | "deleted" }) {
  return (
    <Card className="mx-auto w-full max-w-xl">
      <CardHeader className="gap-3">
        <AccountStatusBadge status={status} className="w-fit" />
        <CardTitle>{status === "suspended" ? "This account is suspended" : "This account has been deleted"}</CardTitle>
        <CardDescription>
          {status === "suspended"
            ? "GharSaathi has suspended this provider. They cannot be booked or messaged while the suspension lasts."
            : "This provider is no longer on GharSaathi."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Link href="/find" className="text-primary underline-offset-4 hover:underline">
          Find another provider
        </Link>
      </CardContent>
    </Card>
  );
}
