import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageLoading } from "@/components/shared/page-loading";
import { CredentialReviewForm } from "@/features/credentials/components/credential-review-form";
import { getCredentialForReview, getSpecialties } from "@/features/credentials/queries";
import { CREDENTIAL_LABELS, QUALIFICATION_LEVEL_LABELS } from "@/features/credentials/schemas";
import { todayInKarachi } from "@/features/onboarding/queries";
import { formatPakistaniMobile } from "@/features/auth/phone";
import { formatKarachi } from "@/lib/i18n/format";

export const metadata: Metadata = { title: "Review credential" };

type Params = PageProps<"/[lang]/admin/verifications/credentials/[credentialId]">["params"];

const EVENT_LABELS: Record<string, string> = {
  submitted: "Submitted",
  resubmitted: "Resubmitted",
  verified: "Approved",
  rejected: "Rejected",
  resubmission_required: "Resubmission requested",
  withdrawn: "Withdrawn by provider",
};

export default function CredentialReviewPage({ params }: PageProps<"/[lang]/admin/verifications/credentials/[credentialId]">) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-primary sm:text-3xl">Review credential</h1>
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
  const { credentialId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(credentialId)) notFound();
  const [c, specialties] = await Promise.all([getCredentialForReview(credentialId), getSpecialties()]);
  if (!c) notFound();
  const names = new Map(specialties.map((s) => [s.slug, s.name]));
  const expired = !!c.expiresOn && c.expiresOn < todayInKarachi();

  return (
    <>
      <Alert>
        <AlertDescription>
          Compare every document with the details below. For registrations, look the number up with the council
          (e.g. the PNMC online register) and check the name matches the provider&rsquo;s verified identity. Do not
          approve on the document alone, and never edit or guess a registration number. Links expire after 60
          seconds; reload to refresh them.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-3">
          <div>
            <CardTitle>{c.title}</CardTitle>
            <p className="text-sm text-muted-foreground">{CREDENTIAL_LABELS[c.type]}</p>
          </div>
          <Badge variant={c.status === "verified" ? "default" : "secondary"}>{expired ? "expired" : c.status}</Badge>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[auto_1fr]">
            <Row label="Provider" value={`${c.displayName} (${c.roles.join(", ")})`} />
            <Row label="Identity (CNIC) check" value={c.identityStatus} />
            <Row label="Level" value={c.qualificationLevel ? QUALIFICATION_LEVEL_LABELS[c.qualificationLevel] : null} />
            <Row label="Institution" value={c.institution} />
            <Row label="Council / issuer" value={c.issuingBody} />
            <Row label="Registration no." value={c.registrationNumber} ltr />
            <Row label="Issued / completed" value={c.issuedOn} />
            <Row label="Valid until" value={c.expiresOn} />
            <Row label="Experience" value={c.experienceYears !== null ? `${c.experienceYears} years` : null} />
            <Row label="Specialties" value={c.specialties.map((s) => names.get(s) ?? s).join(", ")} />
            {c.type === "experience_reference" && (
              <>
                <Row label="Reference" value={c.referenceName} />
                <Row label="Reference phone" value={c.referencePhone ? formatPakistaniMobile(c.referencePhone) : null} ltr />
                <Row label="Relationship" value={c.referenceRelationship} />
              </>
            )}
            <Row label="Submitted" value={`${formatKarachi(c.submittedAt)} · attempt #${c.submissionCount}`} />
            {c.reviewedAt && <Row label="Last reviewed" value={formatKarachi(c.reviewedAt)} />}
            {c.verificationMethod && <Row label="How it was checked" value={c.verificationMethod} />}
            {c.reviewNote && <Row label="Note to provider" value={c.reviewNote} />}
          </dl>
        </CardContent>
      </Card>

      {c.documents.length > 0 && (
        <div className="grid gap-4 md:grid-cols-2">
          {c.documents.map((d) => (
            <Card key={d.label}>
              <CardHeader>
                <CardTitle className="text-base">{d.label}</CardTitle>
              </CardHeader>
              <CardContent>
                {!d.url ? (
                  <p className="text-destructive">Could not load document.</p>
                ) : d.isPdf ? (
                  <a href={d.url} target="_blank" rel="noreferrer noopener" className="text-primary underline">
                    Open PDF (expires in 60 s)
                  </a>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, must not be optimised/cached
                  <img src={d.url} alt={d.label} className="w-full rounded-md border object-contain" referrerPolicy="no-referrer" />
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {c.status === "pending" || c.status === "verified" ? (
        <Card>
          <CardHeader>
            <CardTitle>Decision</CardTitle>
          </CardHeader>
          <CardContent>
            <CredentialReviewForm credentialId={c.id} credentialType={c.type} mode={c.status === "pending" ? "decide" : "revoke"} />
          </CardContent>
        </Card>
      ) : (
        <p className="text-muted-foreground">Waiting for the provider to resubmit ({c.status}).</p>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">History</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="flex flex-col gap-2 text-sm">
            {c.history.map((h, i) => (
              <li key={i}>
                <span className="font-medium">{EVENT_LABELS[h.event] ?? h.event}</span> · {formatKarachi(h.at)}
                {h.byAdmin ? " · by admin" : ""}
                {h.note ? ` — ${h.note}` : ""}
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>
    </>
  );
}
