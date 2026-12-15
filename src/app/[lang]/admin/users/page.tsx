import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FilterBar, FilterField, Pagination } from "@/features/admin/components/admin-ui";
import { listUsers } from "@/features/admin/queries";
import { IDENTITY_STATUS_LABELS, ROLE_LABELS, parseUserFilters } from "@/features/admin/schemas";
import { APP_ROLES } from "@/lib/auth/roles";
import { formatKarachi } from "@/lib/i18n/format";

export const metadata: Metadata = { title: "Users" };

export default function UsersPage({ searchParams }: PageProps<"/[lang]/admin/users">) {
  return (
    <>
      <PageHeader title="Users" description="Search accounts, manage roles, suspensions and deletions. CNIC numbers and documents are never shown here." />
      <Suspense fallback={<PageLoading />}>
        <Users searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Users({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = parseUserFilters(await searchParams);
  const result = await listUsers(f);
  return (
    <>
      <FilterBar action="/admin/users">
        <FilterField id="q" label="Name, email or phone">
          <Input id="q" name="q" defaultValue={f.q} className="w-64" />
        </FilterField>
        <FilterField id="role" label="Role">
          <NativeSelect id="role" name="role" defaultValue={f.role ?? ""}>
            <NativeSelectOption value="">Any role</NativeSelectOption>
            {APP_ROLES.map((r) => (
              <NativeSelectOption key={r} value={r}>
                {ROLE_LABELS[r]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </FilterField>
        <FilterField id="status" label="Account">
          <NativeSelect id="status" name="status" defaultValue={f.status ?? ""}>
            <NativeSelectOption value="">Any</NativeSelectOption>
            <NativeSelectOption value="active">Active</NativeSelectOption>
            <NativeSelectOption value="suspended">Suspended</NativeSelectOption>
            <NativeSelectOption value="deleted">Deleted</NativeSelectOption>
          </NativeSelect>
        </FilterField>
      </FilterBar>

      {!result.rows.length ? (
        <p className="rounded-2xl border bg-card p-6 shadow-sm">No users match these filters.</p>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Roles</TableHead>
              <TableHead>Identity</TableHead>
              <TableHead>Joined</TableHead>
              <TableHead>Last sign-in</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {result.rows.map((u) => (
              <TableRow key={u.id}>
                <TableCell>
                  <Link href={`/admin/users/${u.id}`} className="font-medium underline-offset-4 hover:underline">
                    {u.displayName}
                  </Link>
                  <span className="block text-xs text-muted-foreground" dir="ltr">
                    {u.email}
                  </span>
                  {u.isSuspended && (
                    <Badge variant="destructive" className="mt-1">
                      {u.suspendedUntil ? `Suspended until ${formatKarachi(u.suspendedUntil, "d MMM yyyy")}` : "Suspended"}
                    </Badge>
                  )}
                  {u.deletedAt && (
                    <Badge variant="outline" className="mt-1">
                      Deleted
                    </Badge>
                  )}
                </TableCell>
                <TableCell className="text-sm">{u.roles.map((r) => ROLE_LABELS[r]).join(", ") || "—"}</TableCell>
                <TableCell>
                  <Badge variant={u.identityStatus === "verified" ? "default" : "outline"}>{IDENTITY_STATUS_LABELS[u.identityStatus]}</Badge>
                </TableCell>
                <TableCell className="whitespace-nowrap text-sm">{formatKarachi(u.createdAt, "d MMM yyyy")}</TableCell>
                <TableCell className="whitespace-nowrap text-sm">{u.lastSignInAt ? formatKarachi(u.lastSignInAt) : "Never"}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <Pagination basePath="/admin/users" page={result.page} pageCount={result.pageCount} total={result.total} params={{ q: f.q, role: f.role, status: f.status }} />
    </>
  );
}
