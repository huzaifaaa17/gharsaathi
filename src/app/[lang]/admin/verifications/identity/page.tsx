import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageLoading } from "@/components/shared/page-loading";
import { listVerificationsForAdmin } from "@/features/verification/queries";
import { VERIFICATION_STATUSES, type VerificationStatus } from "@/features/verification/status";
import { IDENTITY_STATUS_LABELS } from "@/features/admin/schemas";
import { formatKarachi } from "@/lib/i18n/format";

export const metadata: Metadata = { title: "Identity reviews" };

const TABS = VERIFICATION_STATUSES.filter((s) => s !== "not_submitted");

export default function IdentityQueuePage({ searchParams }: PageProps<"/[lang]/admin/verifications/identity">) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-primary sm:text-3xl">Identity verification queue</h1>
      <p className="text-muted-foreground">
        Customers and providers. Oldest submissions first; resubmissions are marked. CNIC numbers are masked in this list.
      </p>
      <Suspense fallback={<PageLoading />}>
        <Queue searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Queue({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raw = (await searchParams).status;
  const status: VerificationStatus = (TABS as readonly string[]).includes(String(raw)) ? (raw as VerificationStatus) : "pending";
  const rows = await listVerificationsForAdmin(status);

  return (
    <>
    <nav aria-label="Filter by status">
      <ul className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <li key={t}>
            <Link
              href={t === "pending" ? "/admin/verifications/identity" : `/admin/verifications/identity?status=${t}`}
              aria-current={t === status ? "page" : undefined}
              className={buttonVariants({ variant: t === status ? "default" : "outline", size: "sm" })}
            >
              {IDENTITY_STATUS_LABELS[t]}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
    {!rows.length ? (
      <p className="rounded-2xl border bg-card p-6 shadow-sm">No submissions with this status.</p>
    ) : (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>CNIC</TableHead>
          <TableHead>Roles</TableHead>
          <TableHead>Submitted</TableHead>
          <TableHead>
            <span className="sr-only">Action</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.userId}>
            <TableCell className="font-medium">
              {r.fullLegalName}
              {r.submissionCount > 1 && <Badge variant="outline" className="ms-2">Resubmission #{r.submissionCount}</Badge>}
            </TableCell>
            <TableCell dir="ltr">{r.cnicMasked}</TableCell>
            <TableCell>{r.roles.join(", ")}</TableCell>
            <TableCell>{formatKarachi(r.submittedAt)}</TableCell>
            <TableCell>
              <Link href={`/admin/verifications/identity/${r.userId}`} className={buttonVariants({ size: "sm" })}>
                {status === "pending" ? "Review" : "Open"}
              </Link>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
    )}
    </>
  );
}
