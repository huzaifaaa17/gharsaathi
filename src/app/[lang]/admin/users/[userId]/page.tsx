import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { AuditTable, Facts, Section } from "@/features/admin/components/admin-ui";
import { ReasonForm } from "@/features/admin/components/reason-form";
import { RoleForm } from "@/features/admin/components/role-form";
import { ServiceTable } from "@/features/admin/components/service-table";
import { reinstateUserAction, revokeIdentityAction, setListingBlockedAction } from "@/features/admin/actions";
import { SuspendForm } from "@/features/admin/components/suspend-form";
import { AdminDeleteForm } from "@/features/admin/components/admin-delete-form";
import { getUserDetail } from "@/features/admin/queries";
import { IDENTITY_STATUS_LABELS, ROLE_LABELS } from "@/features/admin/schemas";
import { IDENTITY_REJECTION_REASONS } from "@/features/verification/schemas";
import { formatPakistaniMobile } from "@/features/auth/phone";
import { requireRole } from "@/lib/auth/session";
import { HEALTHCARE_ROLES, isProviderRole } from "@/lib/auth/roles";
import { formatKarachi } from "@/lib/i18n/format";

export const metadata: Metadata = { title: "User" };

export default function UserPage({ params }: PageProps<"/[lang]/admin/users/[userId]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <UserDetail params={params} />
    </Suspense>
  );
}

async function UserDetail({ params }: { params: PageProps<"/[lang]/admin/users/[userId]">["params"] }) {
  const { userId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(userId)) notFound();
  const [me, u] = await Promise.all([requireRole(["admin"]), getUserDetail(userId)]);
  if (!u) notFound();
  const isSelf = me.id === u.id;
  const isProvider = u.roles.some(isProviderRole);
  const isHealthcare = u.roles.some((r) => (HEALTHCARE_ROLES as readonly string[]).includes(r));

  return (
    <>
      <PageHeader
        title={u.displayName}
        description={
          <span className="flex flex-wrap gap-2">
            {u.roles.map((r) => (
              <Badge key={r} variant="secondary">
                {ROLE_LABELS[r]}
              </Badge>
            ))}
            {u.deletedAt && <Badge variant="outline">Deleted</Badge>}
            {u.isSuspended && <Badge variant="destructive">Suspended</Badge>}
          </span>
        }
        actions={
          <Link href="/admin/users" className={buttonVariants({ variant: "outline" })}>
            All users
          </Link>
        }
      />

      <Section title="Account">
        <Facts
          items={[
            ["Email", <span key="e" dir="ltr">{u.email ?? "—"}</span>],
            ["Phone", <span key="p" dir="ltr">{u.phone ? formatPakistaniMobile(u.phone) : "—"}</span>],
            ["Joined", formatKarachi(u.createdAt)],
            ["Last sign-in", u.lastSignInAt ? formatKarachi(u.lastSignInAt) : "Never"],
            ["Bookings", <Link key="b" href={`/admin/bookings?user=${u.id}`} className="underline underline-offset-4">{u.bookingCount} as customer or provider</Link>],
            ["Reports", `${u.reportsAgainst} about this person · ${u.reportsFiled} filed by them`],
            ["Blocked by", u.blockedBy === 1 ? "1 person" : `${u.blockedBy} people`],
          ]}
        />
      </Section>

      <Section title="Verification">
        <Facts
          items={[
            [
              "Identity (CNIC)",
              <span key="i" className="flex flex-wrap items-center gap-2">
                <Badge variant={u.identityStatus === "verified" ? "default" : "outline"}>{IDENTITY_STATUS_LABELS[u.identityStatus]}</Badge>
                {u.identityRejectionReason && <span className="text-sm text-muted-foreground">{IDENTITY_REJECTION_REASONS[u.identityRejectionReason]}</span>}
                {u.identityStatus !== "not_submitted" && (
                  <Link href={`/admin/verifications/identity/${u.id}`} className="text-sm underline underline-offset-4">
                    Open submission
                  </Link>
                )}
              </span>,
            ],
            ...(isProvider
              ? ([
                  [
                    "Police",
                    <Link key="pol" href={`/admin/verifications/police/${u.id}`} className="underline underline-offset-4">
                      Manage police verification
                    </Link>,
                  ],
                ] as [string, React.ReactNode][])
              : []),
            ...(isHealthcare
              ? ([
                  [
                    "Credentials",
                    <Link key="cred" href="/admin/verifications/credentials" className="underline underline-offset-4">
                      Credential queue
                    </Link>,
                  ],
                ] as [string, React.ReactNode][])
              : []),
          ]}
        />
        {u.identityStatus === "verified" && (
          <details className="rounded-2xl border bg-card p-5 shadow-sm">
            <summary className="cursor-pointer font-medium">Revoke identity verification</summary>
            <p className="my-3 text-sm text-muted-foreground">
              Use only if the documents turn out to be wrong. The person is asked to resubmit and cannot book or publish services until approved again.
            </p>
            <ReasonForm
              action={revokeIdentityAction.bind(null, u.id)}
              submitLabel="Revoke and ask for resubmission"
              variant="destructive"
              success="Verification revoked."
              confirm="Revoke this person's identity verification?"
              description="The person sees this reason. Describe the document problem only."
            />
          </details>
        )}
      </Section>

      {u.deletedAt ? (
        <Alert>
          <AlertDescription>
            This account was deleted on {formatKarachi(u.deletedAt)}. Personal data was erased; past bookings, chats, reviews and reports are kept as
            &ldquo;Deleted user&rdquo;.
          </AlertDescription>
        </Alert>
      ) : (
        <Section title={u.isSuspended ? "Suspended" : "Suspension"}>
          {u.isSuspended && u.suspendedAt ? (
            <>
              <Alert variant="destructive">
                <AlertDescription>
                  Suspended {formatKarachi(u.suspendedAt)}, {u.suspendedUntil ? `until ${formatKarachi(u.suspendedUntil)}` : "until an admin reinstates"}.
                  Reason: {u.suspensionReason ?? "—"}
                </AlertDescription>
              </Alert>
              <ReasonForm action={reinstateUserAction.bind(null, u.id)} submitLabel="Reinstate account now" success="Account reinstated." />
            </>
          ) : isSelf ? (
            <p className="text-sm text-muted-foreground">You cannot suspend your own account.</p>
          ) : (
            <SuspendForm userId={u.id} name={u.displayName} />
          )}
        </Section>
      )}

      {u.listing && (
        <Section title="Marketplace listing">
          <Facts
            items={[
              ["Headline", u.listing.headline || "—"],
              ["Listed", u.listing.isListed ? "Yes" : "No"],
              ...(u.listing.blockedAt ? ([["Blocked", `${formatKarachi(u.listing.blockedAt)} — ${u.listing.blockReason ?? ""}`]] as [string, string][]) : []),
            ]}
          />
          {u.listing.blockedAt ? (
            <ReasonForm action={setListingBlockedAction.bind(null, u.id, false)} submitLabel="Unblock listing" success="Listing unblocked. The provider can list again." />
          ) : (
            <ReasonForm
              action={setListingBlockedAction.bind(null, u.id, true)}
              submitLabel="Block listing"
              variant="destructive"
              success="Listing blocked."
              description="Hides the profile from search and stops the provider re-listing. The provider is told the reason."
            />
          )}
        </Section>
      )}

      {u.services.length > 0 && (
        <Section title="Services">
          <ServiceTable rows={u.services} showProvider={false} />
        </Section>
      )}

      <Section title="Roles">
        {u.deletedAt ? <p className="text-sm text-muted-foreground">Deleted accounts have no roles.</p> : <RoleForm userId={u.id} roles={u.roles} isSelf={isSelf} />}
        <p className="text-xs text-muted-foreground">
          Roles never come from the browser: they are stored in the database and only admins can change them. A nurse or physiotherapist role does not allow
          publishing healthcare services until credentials are approved.
        </p>
      </Section>

      {!u.deletedAt && !isSelf && (
        <Section title="Delete account">
          {u.roles.includes("admin") ? (
            <p className="text-sm text-muted-foreground">Remove the admin role before deleting an admin account.</p>
          ) : (
            <details className="rounded-2xl border border-destructive/40 bg-card p-5 shadow-sm">
              <summary className="cursor-pointer font-medium text-destructive">Delete this account permanently</summary>
              <p className="my-3 text-sm text-muted-foreground">
                Erases name, phone, CNIC records, documents, addresses and the login. Pending and confirmed bookings, open job posts and applications
                are cancelled and the other people notified. Past bookings, chats, reviews and reports are kept as &ldquo;Deleted user&rdquo;. To stop
                someone temporarily, suspend them instead.
              </p>
              <AdminDeleteForm userId={u.id} name={u.displayName} />
            </details>
          )}
        </Section>
      )}

      <Section title="Admin actions on this account">
        <AuditTable rows={u.audit} showTarget={false} />
      </Section>
    </>
  );
}
