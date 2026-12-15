import type { Metadata } from "next";
import { Suspense } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PageLoading } from "@/components/shared/page-loading";
import { PoliceApplicationForm, PoliceEvidenceForm, StartPoliceButton } from "@/features/police/components/police-provider-forms";
import { getMyPoliceVerification } from "@/features/police/queries";
import { karachiToday } from "@/features/police/schemas";
import {
  POLICE_VIEW_DESCRIPTIONS,
  POLICE_VIEW_LABELS,
  REJECTION_REASON_LABELS,
  policeActions,
  policeView,
} from "@/features/police/status";
import { requireRole } from "@/lib/auth/session";
import { PROVIDER_ROLES } from "@/lib/auth/roles";
import { formatKarachi } from "@/lib/i18n/format";

export const metadata: Metadata = { title: "Police verification" };

export default function PolicePage() {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 py-6 sm:py-10">
      <header className="flex flex-col gap-2">
        <h1 className="text-2xl sm:text-3xl font-bold text-primary">Police verification</h1>
        <p className="text-muted-foreground">
          Apply for a police character certificate at your local police service centre (e.g. Police Khidmat Markaz), then
          upload it here. GharSaathi marks you &ldquo;police verified&rdquo; only after a reviewer confirms the certificate
          with the issuing authority. This is separate from your CNIC check, and we never infer anything about your
          background from your CNIC.
        </p>
        <p className="text-sm text-muted-foreground">
          Recommended for house helpers. Customers only see whether you are police verified — never your certificate or
          its details.
        </p>
      </header>
      <Suspense fallback={<PageLoading />}>
        <Police />
      </Suspense>
    </div>
  );
}

async function Police() {
  const user = await requireRole(PROVIDER_ROLES);
  const record = await getMyPoliceVerification();
  const today = karachiToday();
  const view = policeView(record, today);
  const actions = policeActions(view);
  const defaults = { authority: record?.authority, district: record?.district };

  return (
    <>
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div className="flex flex-col gap-1">
            <CardTitle className="text-base">Status</CardTitle>
            <CardDescription>{POLICE_VIEW_DESCRIPTIONS[view]}</CardDescription>
          </div>
          <Badge variant={view === "completed" ? "default" : view === "rejected" || view === "expired" ? "destructive" : "secondary"}>
            {POLICE_VIEW_LABELS[view]}
          </Badge>
        </CardHeader>
        {record && (
          <CardContent>
            <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
              {record.requestedByAdmin && record.requestNote && (
                <>
                  <dt className="text-muted-foreground">Request from GharSaathi</dt>
                  <dd>{record.requestNote}</dd>
                </>
              )}
              {record.authority && (
                <>
                  <dt className="text-muted-foreground">Authority</dt>
                  <dd>
                    {record.authority}
                    {record.district ? `, ${record.district}` : ""}
                  </dd>
                </>
              )}
              {record.applicationReference && (
                <>
                  <dt className="text-muted-foreground">Application no.</dt>
                  <dd dir="ltr">{record.applicationReference}</dd>
                </>
              )}
              {record.referenceNumber && (
                <>
                  <dt className="text-muted-foreground">Certificate no.</dt>
                  <dd dir="ltr">{record.referenceNumber}</dd>
                </>
              )}
              {record.verifiedOn && (
                <>
                  <dt className="text-muted-foreground">Certificate date</dt>
                  <dd>{record.verifiedOn}</dd>
                </>
              )}
              {record.expiresOn && (
                <>
                  <dt className="text-muted-foreground">Valid until</dt>
                  <dd>{record.expiresOn}</dd>
                </>
              )}
              {record.reviewedAt && (
                <>
                  <dt className="text-muted-foreground">Reviewed</dt>
                  <dd>{formatKarachi(record.reviewedAt, "d MMM yyyy")}</dd>
                </>
              )}
              {view === "rejected" && record.rejectionReason && (
                <>
                  <dt className="text-muted-foreground">Reason</dt>
                  <dd>{REJECTION_REASON_LABELS[record.rejectionReason]}</dd>
                </>
              )}
              {record.reviewNote && (
                <>
                  <dt className="text-muted-foreground">Reviewer note</dt>
                  <dd>{record.reviewNote}</dd>
                </>
              )}
            </dl>
          </CardContent>
        )}
      </Card>

      {view === "none" && actions.canStart && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Get started</CardTitle>
            <CardDescription>Starting does not change your profile; it lets you track your application here.</CardDescription>
          </CardHeader>
          <CardContent>
            <StartPoliceButton />
          </CardContent>
        </Card>
      )}

      {view !== "none" && actions.canFileApplication && view !== "pending" && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Step 1 — I have applied</CardTitle>
            <CardDescription>Already applied but still waiting for the certificate? Record the application.</CardDescription>
          </CardHeader>
          <CardContent>
            <PoliceApplicationForm defaults={{ ...defaults, applicationReference: record?.applicationReference, appliedOn: record?.appliedOn }} />
          </CardContent>
        </Card>
      )}

      {view !== "none" && actions.canSubmitEvidence && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{view === "pending" ? "Upload the certificate" : "Step 2 — Upload the certificate"}</CardTitle>
          </CardHeader>
          <CardContent>
            <PoliceEvidenceForm userId={user.id} defaults={defaults} />
          </CardContent>
        </Card>
      )}

      {view === "submitted" && (
        <Alert>
          <AlertDescription>Nothing to do right now. We will update this page after review.</AlertDescription>
        </Alert>
      )}
    </>
  );
}
