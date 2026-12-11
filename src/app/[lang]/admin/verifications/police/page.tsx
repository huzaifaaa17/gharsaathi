import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { PageLoading } from "@/components/shared/page-loading";
import { RequestPoliceButton } from "@/features/police/components/police-admin-forms";
import { listPoliceForAdmin, listProvidersWithoutPolice } from "@/features/police/queries";
import { POLICE_VIEW_LABELS } from "@/features/police/status";
import { formatKarachi } from "@/lib/i18n/format";

export const metadata: Metadata = { title: "Police verification" };

export default function PoliceQueuePage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold text-primary sm:text-3xl">Police verification</h1>
      <p className="text-muted-foreground">
        Only mark a provider police verified after confirming the certificate with the issuing authority. Submitted
        evidence is listed first.
      </p>
      <Suspense fallback={<PageLoading />}>
        <Queue />
        <NotStarted />
      </Suspense>
    </div>
  );
}

async function Queue() {
  const rows = await listPoliceForAdmin();
  return (
    <section aria-labelledby="open-heading" className="flex flex-col gap-3">
      <h2 id="open-heading" className="text-xl font-semibold">
        Open
      </h2>
      {!rows.length ? (
        <p className="rounded-2xl border bg-card p-6 shadow-sm">Nothing open.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Provider</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Authority</TableHead>
              <TableHead>Updated</TableHead>
              <TableHead>
                <span className="sr-only">Action</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.providerId}>
                <TableCell className="font-medium">
                  {r.displayName}
                  {r.submissionCount > 1 && <Badge variant="outline" className="ms-2">Attempt #{r.submissionCount}</Badge>}
                </TableCell>
                <TableCell>
                  <Badge variant={r.status === "submitted" ? "default" : "secondary"}>{POLICE_VIEW_LABELS[r.status]}</Badge>
                </TableCell>
                <TableCell>{r.authority ?? "—"}</TableCell>
                <TableCell>{formatKarachi(r.submittedAt ?? r.requestedAt)}</TableCell>
                <TableCell>
                  <Link
                    href={`/admin/verifications/police/${r.providerId}`}
                    className={buttonVariants({ size: "sm", variant: r.status === "submitted" ? "default" : "outline" })}
                  >
                    {r.status === "submitted" ? "Review" : "View"}
                  </Link>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

async function NotStarted() {
  const rows = await listProvidersWithoutPolice();
  return (
    <section aria-labelledby="none-heading" className="flex flex-col gap-3">
      <h2 id="none-heading" className="text-xl font-semibold">
        Providers who have not started
      </h2>
      {!rows.length ? (
        <p className="rounded-2xl border bg-card p-6 shadow-sm">Every provider has started police verification.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Provider</TableHead>
              <TableHead>Roles</TableHead>
              <TableHead>
                <span className="sr-only">Action</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.providerId}>
                <TableCell className="font-medium">{r.displayName}</TableCell>
                <TableCell>{r.roles.join(", ")}</TableCell>
                <TableCell>
                  <RequestPoliceButton providerId={r.providerId} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}
