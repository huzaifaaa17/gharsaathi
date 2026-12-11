import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Pagination } from "@/features/admin/components/admin-ui";
import { listReports } from "@/features/admin/queries";
import { REPORT_STATUSES, parseReportFilters } from "@/features/admin/schemas";
import { REPORT_REASON_LABELS, REPORT_STATUS_LABELS } from "@/features/reports/schemas";
import { formatKarachi } from "@/lib/i18n/format";

export const metadata: Metadata = { title: "Reports & complaints" };

export default function ReportsPage({ searchParams }: PageProps<"/[lang]/admin/reports">) {
  return (
    <>
      <PageHeader title="Reports & complaints" description="Reports from customers and providers about people, bookings and messages. Oldest first." />
      <Suspense fallback={<PageLoading />}>
        <Reports searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Reports({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = parseReportFilters(await searchParams);
  const result = await listReports(f);
  const tabs = [{ value: undefined, label: "Needs action" }, ...REPORT_STATUSES.map((s) => ({ value: s, label: REPORT_STATUS_LABELS[s] }))];
  return (
    <>
      <nav aria-label="Filter by status">
        <ul className="flex flex-wrap gap-2">
          {tabs.map((t) => (
            <li key={t.label}>
              <Link
                href={t.value ? `/admin/reports?status=${t.value}` : "/admin/reports"}
                aria-current={t.value === f.status ? "page" : undefined}
                className={buttonVariants({ variant: t.value === f.status ? "default" : "outline", size: "sm" })}
              >
                {t.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {!result.rows.length ? (
        <p className="rounded-2xl border bg-card p-6 shadow-sm">No reports here.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Reason</TableHead>
              <TableHead>About</TableHead>
              <TableHead>From</TableHead>
              <TableHead>Received</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell>
                  <Link href={`/admin/reports/${r.id}`} className="font-medium underline-offset-4 hover:underline">
                    {REPORT_REASON_LABELS[r.reason]}
                  </Link>
                  <span className="block max-w-xs truncate text-xs text-muted-foreground">{r.details}</span>
                </TableCell>
                <TableCell className="text-sm">
                  {r.reportedName ?? "—"}
                  {r.messageId && <Badge variant="outline" className="ms-2">Message</Badge>}
                  {r.reviewId && <Badge variant="outline" className="ms-2">Review</Badge>}
                  {r.bookingId && <Badge variant="outline" className="ms-2">Booking</Badge>}
                </TableCell>
                <TableCell className="text-sm">{r.reporterName}</TableCell>
                <TableCell className="whitespace-nowrap text-sm">{formatKarachi(r.createdAt)}</TableCell>
                <TableCell>
                  <Badge variant={r.status === "open" ? "destructive" : r.status === "in_review" ? "default" : "secondary"}>{REPORT_STATUS_LABELS[r.status]}</Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pagination basePath="/admin/reports" page={result.page} pageCount={result.pageCount} total={result.total} params={{ status: f.status }} />
    </>
  );
}
