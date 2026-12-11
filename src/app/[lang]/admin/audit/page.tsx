import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { AuditTable, FilterBar, FilterField, Pagination } from "@/features/admin/components/admin-ui";
import { listAuditLogs } from "@/features/admin/queries";
import { AUDIT_AREAS, parseAuditFilters } from "@/features/admin/schemas";

export const metadata: Metadata = { title: "Audit log" };

export default function AuditPage({ searchParams }: PageProps<"/[lang]/admin/audit">) {
  return (
    <>
      <PageHeader
        title="Audit log"
        description="Every sensitive admin action: verification decisions, document and CNIC views, role changes, suspensions, listing and service blocks, booking and report changes. Entries cannot be edited or deleted from the app."
      />
      <Suspense fallback={<PageLoading />}>
        <Audit searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Audit({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = parseAuditFilters(await searchParams);
  const result = await listAuditLogs(f);
  return (
    <>
      <FilterBar action="/admin/audit">
        <FilterField id="area" label="Area">
          <NativeSelect id="area" name="area" defaultValue={f.area ?? ""}>
            <NativeSelectOption value="">All</NativeSelectOption>
            {Object.entries(AUDIT_AREAS).map(([value, label]) => (
              <NativeSelectOption key={value} value={value}>
                {label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </FilterField>
        <FilterField id="target" label="Target id">
          <Input id="target" name="target" defaultValue={f.target} className="w-72 font-mono" dir="ltr" />
        </FilterField>
      </FilterBar>
      <AuditTable rows={result.rows} />
      <Pagination basePath="/admin/audit" page={result.page} pageCount={result.pageCount} total={result.total} params={{ area: f.area, target: f.target }} />
    </>
  );
}
