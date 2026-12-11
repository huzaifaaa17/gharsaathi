import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageLoading } from "@/components/shared/page-loading";
import { listCredentialsForAdmin } from "@/features/credentials/queries";
import { CREDENTIAL_LABELS } from "@/features/credentials/schemas";
import { formatKarachi } from "@/lib/i18n/format";

export const metadata: Metadata = { title: "Credential reviews" };

export default function CredentialQueuePage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-primary sm:text-3xl">Professional credential queue</h1>
      <p className="text-muted-foreground">
        Oldest submissions first. Check each document by hand and confirm registrations with the council before
        approving. Nothing is approved automatically.
      </p>
      <Suspense fallback={<PageLoading />}>
        <Queue />
      </Suspense>
    </div>
  );
}

async function Queue() {
  const rows = await listCredentialsForAdmin();
  if (!rows.length) return <p className="rounded-2xl border bg-card p-6 shadow-sm">No credentials waiting for review.</p>;

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Provider</TableHead>
          <TableHead>Credential</TableHead>
          <TableHead>Submitted</TableHead>
          <TableHead>
            <span className="sr-only">Action</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow key={r.id}>
            <TableCell className="font-medium">{r.displayName}</TableCell>
            <TableCell>
              <span className="block">{r.title}</span>
              <span className="text-sm text-muted-foreground">{CREDENTIAL_LABELS[r.type]}</span>
              {r.submissionCount > 1 && <Badge variant="outline" className="ms-2">Resubmission #{r.submissionCount}</Badge>}
            </TableCell>
            <TableCell>{formatKarachi(r.submittedAt)}</TableCell>
            <TableCell>
              <Link href={`/admin/verifications/credentials/${r.id}`} className={buttonVariants({ size: "sm" })}>
                Review
              </Link>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
