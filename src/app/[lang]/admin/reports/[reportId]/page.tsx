import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { AuditTable, Facts, Section } from "@/features/admin/components/admin-ui";
import { BookingFacts } from "@/features/admin/components/booking-summary";
import { ReportUpdateForm } from "@/features/admin/components/report-update-form";
import { ReviewModerationCard } from "@/features/admin/components/review-moderation";
import { getReport } from "@/features/admin/queries";
import { REPORT_REASON_LABELS, REPORT_STATUS_LABELS } from "@/features/reports/schemas";
import { formatKarachi } from "@/lib/i18n/format";

export const metadata: Metadata = { title: "Report" };

export default function ReportPage({ params }: PageProps<"/[lang]/admin/reports/[reportId]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <ReportDetail params={params} />
    </Suspense>
  );
}

async function ReportDetail({ params }: { params: PageProps<"/[lang]/admin/reports/[reportId]">["params"] }) {
  const { reportId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(reportId)) notFound();
  const r = await getReport(reportId);
  if (!r) notFound();
  return (
    <>
      <PageHeader
        title={REPORT_REASON_LABELS[r.reason]}
        description={<Badge variant={r.status === "open" ? "destructive" : "secondary"}>{REPORT_STATUS_LABELS[r.status]}</Badge>}
        actions={
          <Link href="/admin/reports" className={buttonVariants({ variant: "outline" })}>
            All reports
          </Link>
        }
      />
      <Section title="Report">
        <Facts
          items={[
            [
              "From",
              <Link key="f" href={`/admin/users/${r.reporterId}`} className="underline underline-offset-4">
                {r.reporterName}
              </Link>,
            ],
            [
              "About",
              r.reportedUserId ? (
                <Link key="a" href={`/admin/users/${r.reportedUserId}`} className="underline underline-offset-4">
                  {r.reportedName}
                </Link>
              ) : (
                "—"
              ),
            ],
            ["Received", formatKarachi(r.createdAt)],
            ["What happened", <p key="d" className="whitespace-pre-wrap">{r.details}</p>],
            ...(r.handledAt ? ([["Last handled", `${formatKarachi(r.handledAt)}${r.handledByName ? ` by ${r.handledByName}` : ""}`]] as [string, string][]) : []),
            ...(r.adminNote ? ([["Outcome note", r.adminNote]] as [string, string][]) : []),
          ]}
        />
      </Section>

      {r.message && (
        <Section title="Reported message">
          <p className="text-xs text-muted-foreground">
            Admins can read only the reported message, not the rest of the conversation.
          </p>
          <blockquote className="rounded-lg border-s-4 bg-muted p-4">
            <p className="whitespace-pre-wrap">{r.message.body || <em>(no text)</em>}</p>
            <footer className="mt-2 text-xs text-muted-foreground">
              {r.message.senderName} · {formatKarachi(r.message.createdAt)}
              {r.message.attachmentCount > 0 && ` · ${r.message.attachmentCount} attachment(s) not shown`}
            </footer>
          </blockquote>
        </Section>
      )}

      {r.review && (
        <Section title="Reported review">
          <ReviewModerationCard review={r.review} />
        </Section>
      )}

      {r.booking && (
        <Section
          title="Booking"
          action={
            <Link href={`/admin/bookings/${r.booking.id}`} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Open booking
            </Link>
          }
        >
          <BookingFacts b={r.booking} />
        </Section>
      )}

      <Section title="Update">
        <ReportUpdateForm reportId={r.id} current={r.status} />
        {r.reportedUserId && (
          <p className="text-sm text-muted-foreground">
            To suspend the reported person or block their listing, open{" "}
            <Link href={`/admin/users/${r.reportedUserId}`} className="underline underline-offset-4">
              their account
            </Link>
            .
          </p>
        )}
      </Section>

      <Section title="History">
        <AuditTable rows={r.audit} showTarget={false} />
      </Section>
    </>
  );
}
