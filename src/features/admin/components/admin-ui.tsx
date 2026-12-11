import type { ReactNode } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatKarachi } from "@/lib/i18n/format";
import { auditTargetHref } from "../audit";
import type { AuditRow } from "../queries";
import { toQuery } from "../schemas";

/** One number on the overview, optionally linking to the list behind it. */
export function StatCard({ label, value, href, hint, tone }: { label: string; value: number; href?: string; hint?: string; tone?: "warn" }) {
  const body = (
    <Card className={`h-full ${href ? "transition-colors hover:bg-muted" : ""}`}>
      <CardHeader className="gap-1">
        <p className="text-sm text-muted-foreground">{label}</p>
        <CardTitle className={`text-3xl tabular-nums ${tone === "warn" && value > 0 ? "text-destructive" : ""}`}>{value.toLocaleString("en-PK")}</CardTitle>
        {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
      </CardHeader>
    </Card>
  );
  return href ? (
    <Link href={href} className="rounded-xl focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      {body}
    </Link>
  ) : (
    body
  );
}

/** Previous / next links that keep the current filters. */
export function Pagination({
  basePath,
  page,
  pageCount,
  total,
  params,
}: {
  basePath: string;
  page: number;
  pageCount: number;
  total: number;
  params: Record<string, string | number | undefined>;
}) {
  if (pageCount <= 1) return <p className="text-sm text-muted-foreground">{total.toLocaleString("en-PK")} total</p>;
  const link = (p: number) => `${basePath}${toQuery({ ...params, page: p })}`;
  return (
    <nav aria-label="Pages" className="flex flex-wrap items-center gap-3">
      {page > 1 ? (
        <Link href={link(page - 1)} className={buttonVariants({ variant: "outline", size: "sm" })}>
          Previous
        </Link>
      ) : null}
      <span className="text-sm text-muted-foreground">
        Page {page} of {pageCount} · {total.toLocaleString("en-PK")} total
      </span>
      {page < pageCount ? (
        <Link href={link(page + 1)} className={buttonVariants({ variant: "outline", size: "sm" })}>
          Next
        </Link>
      ) : null}
    </nav>
  );
}

/** A GET form: filters live in the URL, so they survive refresh and can be shared. */
export function FilterBar({ action, children }: { action: string; children: ReactNode }) {
  return (
    <form action={action} method="get" role="search" className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4">
      {children}
      <button type="submit" className={buttonVariants({ size: "default" })}>
        Apply
      </button>
      <Link href={action} className={buttonVariants({ variant: "ghost" })}>
        Clear
      </Link>
    </form>
  );
}

export function FilterField({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children}
    </div>
  );
}

export function Section({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
        <CardTitle className="text-lg">{title}</CardTitle>
        {action}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">{children}</CardContent>
    </Card>
  );
}

/** Term/value rows for detail pages. */
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-[10rem_1fr]">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <dt className="text-sm text-muted-foreground">{k}</dt>
          <dd className="min-w-0 break-words">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function AuditTable({ rows, showTarget = true }: { rows: AuditRow[]; showTarget?: boolean }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">No admin actions recorded.</p>;
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>When</TableHead>
          <TableHead>Admin</TableHead>
          <TableHead>Action</TableHead>
          {showTarget && <TableHead>Target</TableHead>}
          <TableHead>Change / reason</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((a) => {
          const href = auditTargetHref(a);
          return (
            <TableRow key={a.id}>
              <TableCell className="whitespace-nowrap">{formatKarachi(a.createdAt)}</TableCell>
              <TableCell>{a.adminName}</TableCell>
              <TableCell>
                <Badge variant={a.action.startsWith("document.") || a.action.endsWith("cnic_viewed") ? "outline" : "secondary"}>{a.action}</Badge>
              </TableCell>
              {showTarget && (
                <TableCell className="text-xs">
                  {href ? (
                    <Link href={href} className="underline underline-offset-4">
                      {a.targetTable}
                    </Link>
                  ) : (
                    a.targetTable
                  )}
                  <span className="block font-mono text-muted-foreground" dir="ltr">
                    {a.targetId.slice(0, 8)}
                  </span>
                </TableCell>
              )}
              <TableCell className="max-w-sm text-sm">
                {a.change && <span className="block">{a.change}</span>}
                {a.reason && <span className="block text-muted-foreground">“{a.reason}”</span>}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
