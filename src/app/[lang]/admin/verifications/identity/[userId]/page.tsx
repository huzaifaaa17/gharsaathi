import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageLoading } from "@/components/shared/page-loading";
import { ReviewForm } from "@/features/verification/components/review-form";
import { getVerificationForReview } from "@/features/verification/queries";
import { formatPakistaniMobile } from "@/features/auth/phone";
import { formatKarachi } from "@/lib/i18n/format";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { IDENTITY_STATUS_LABELS } from "@/features/admin/schemas";
import { IDENTITY_REJECTION_REASONS } from "@/features/verification/schemas";

export const metadata: Metadata = { title: "Review identity" };

const DOC_TITLES = { cnicFront: "CNIC front", cnicBack: "CNIC back", photo: "Photograph" } as const;

export default function ReviewPage({ params }: PageProps<"/[lang]/admin/verifications/identity/[userId]">) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-primary sm:text-3xl">Review identity</h1>
      <Suspense fallback={<PageLoading />}>
        <Review params={params} />
      </Suspense>
    </div>
  );
}

async function Review({ params }: { params: PageProps<"/[lang]/admin/verifications/identity/[userId]">["params"] }) {
  const { userId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(userId)) notFound();
  const v = await getVerificationForReview(userId);
  if (!v) notFound();

  return (
    <>
      <Alert>
        <AlertDescription>
          Compare the photograph with the CNIC and check the name and number match. This is a manual document
          check — do not record it as NADRA or police verification. Document links expire after 60 seconds;
          reload the page to refresh them.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader>
          <CardTitle>{v.fullLegalName}</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-[auto_1fr]">
            <dt className="text-muted-foreground">CNIC</dt>
            <dd dir="ltr" className="font-mono">
              {v.cnicDisplay}
              {v.cnicIsFull && <span className="ms-2 font-sans text-sm text-muted-foreground">(viewing is logged)</span>}
            </dd>
            <dt className="text-muted-foreground">Phone (unverified)</dt>
            <dd dir="ltr">{v.phone ? formatPakistaniMobile(v.phone) : "—"}</dd>
            <dt className="text-muted-foreground">Address</dt>
            <dd>{v.address ? `${v.address.line}, ${v.address.area}, ${v.address.city}` : "—"}{v.address?.landmark ? ` (near ${v.address.landmark})` : ""}</dd>
            <dt className="text-muted-foreground">Submitted</dt>
            <dd>{formatKarachi(v.submittedAt)} · attempt #{v.submissionCount}</dd>
            <dt className="text-muted-foreground">Consent</dt>
            <dd>{v.consentVersion}, given {formatKarachi(v.consentGivenAt)}</dd>
            <dt className="text-muted-foreground">Status</dt>
            <dd>{IDENTITY_STATUS_LABELS[v.status]}</dd>
            {v.rejectionReason && (
              <>
                <dt className="text-muted-foreground">Reason</dt>
                <dd>{IDENTITY_REJECTION_REASONS[v.rejectionReason]}</dd>
              </>
            )}
            {v.reviewNote && v.status !== "pending" && (
              <>
                <dt className="text-muted-foreground">Note to user</dt>
                <dd>{v.reviewNote}</dd>
              </>
            )}
          </dl>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-3">
        {v.documents.map((d) => (
          <Card key={d.kind}>
            <CardHeader>
              <CardTitle className="text-base">{DOC_TITLES[d.kind]}</CardTitle>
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
                <img src={d.url} alt={DOC_TITLES[d.kind]} className="w-full rounded-md border object-contain" referrerPolicy="no-referrer" />
              )}
            </CardContent>
          </Card>
        ))}
      </div>

      {v.status === "pending" ? (
        <Card>
          <CardHeader>
            <CardTitle>Decision</CardTitle>
          </CardHeader>
          <CardContent>
            <ReviewForm userId={v.userId} />
          </CardContent>
        </Card>
      ) : (
        <p className="text-muted-foreground">This submission has already been decided ({IDENTITY_STATUS_LABELS[v.status]}).</p>
      )}
      <Link href={`/admin/users/${v.userId}`} className={buttonVariants({ variant: "outline", className: "self-start" })}>
        Open user record
      </Link>
    </>
  );
}
