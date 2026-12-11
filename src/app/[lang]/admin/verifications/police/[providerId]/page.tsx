import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageLoading } from "@/components/shared/page-loading";
import { PoliceReviewForm } from "@/features/police/components/police-admin-forms";
import { getPoliceForReview } from "@/features/police/queries";
import { karachiToday } from "@/features/police/schemas";
import { POLICE_VIEW_LABELS, REJECTION_REASON_LABELS, policeView } from "@/features/police/status";
import { formatKarachi } from "@/lib/i18n/format";

export const metadata: Metadata = { title: "Review police verification" };

type Params = PageProps<"/[lang]/admin/verifications/police/[providerId]">["params"];

export default function PoliceReviewPage({ params }: PageProps<"/[lang]/admin/verifications/police/[providerId]">) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-primary sm:text-3xl">Review police verification</h1>
      <Suspense fallback={<PageLoading />}>
        <Review params={params} />
      </Suspense>
    </div>
  );
}

function Row({ label, value, ltr }: { label: string; value: string | null | undefined; ltr?: boolean }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd dir={ltr ? "ltr" : undefined}>{value || "—"}</dd>
    </>
  );
}

async function Review({ params }: { params: Params }) {
  const { providerId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(providerId)) notFound();
  const data = await getPoliceForReview(providerId);
  if (!data) notFound();
  const { record, document } = data;
  const view = policeView(record, karachiToday());

  return (
    <>
      <Alert>
        <AlertDescription>
          Confirm the certificate with the issuing police authority (official portal, phone or letter) before approving,
          and record how you did it. Do not draw any conclusion from the CNIC. The document link expires after 60
          seconds; reload to refresh it.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <CardTitle>{data.displayName}</CardTitle>
          <Badge variant={view === "completed" ? "default" : "secondary"}>{POLICE_VIEW_LABELS[view]}</Badge>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[auto_1fr]">
            <Row label="Roles" value={data.roles.join(", ")} />
            {record && (
              <>
                <Row label="Requested" value={`${formatKarachi(record.requestedAt)}${record.requestedByAdmin ? " (by admin)" : ""}`} />
                <Row label="Authority" value={record.authority ? `${record.authority}${record.district ? `, ${record.district}` : ""}` : null} />
                <Row label="Application no." value={record.applicationReference} ltr />
                <Row label="Applied on" value={record.appliedOn} />
                <Row label="Certificate no." value={record.referenceNumber} ltr />
                <Row label="Certificate date" value={record.verifiedOn} />
                <Row label="Valid until" value={record.expiresOn} />
                <Row
                  label="Submitted"
                  value={record.submittedAt ? `${formatKarachi(record.submittedAt)} · attempt #${record.submissionCount}` : null}
                />
                {record.reviewedAt && <Row label="Reviewed" value={formatKarachi(record.reviewedAt)} />}
                {record.rejectionReason && <Row label="Reason" value={REJECTION_REASON_LABELS[record.rejectionReason]} />}
                {record.reviewNote && <Row label="Note" value={record.reviewNote} />}
              </>
            )}
          </dl>
        </CardContent>
      </Card>

      {document && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Certificate</CardTitle>
          </CardHeader>
          <CardContent>
            {!document.url ? (
              <p className="text-destructive">Could not load document.</p>
            ) : document.isPdf ? (
              <a href={document.url} target="_blank" rel="noreferrer noopener" className="text-primary underline">
                Open PDF (expires in 60 s)
              </a>
            ) : (
              // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, must not be optimised/cached
              <img src={document.url} alt="Police certificate" className="w-full rounded-md border object-contain" referrerPolicy="no-referrer" />
            )}
          </CardContent>
        </Card>
      )}

      {view === "submitted" || view === "completed" ? (
        <Card>
          <CardHeader>
            <CardTitle>Decision</CardTitle>
          </CardHeader>
          <CardContent>
            <PoliceReviewForm providerId={providerId} mode={view === "submitted" ? "decide" : "revoke"} defaultExpiresOn={record?.expiresOn ?? null} />
          </CardContent>
        </Card>
      ) : (
        <p className="text-muted-foreground">
          {record ? "Waiting for the provider to submit a certificate." : "This provider has not started police verification."}
        </p>
      )}
    </>
  );
}
