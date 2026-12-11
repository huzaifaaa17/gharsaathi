import type { Metadata } from "next";
import { Suspense } from "react";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { ActionButton } from "@/components/shared/action-button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { FilterBar, FilterField, Pagination, Section } from "@/features/admin/components/admin-ui";
import { ServiceTable } from "@/features/admin/components/service-table";
import { setCategoryActiveAction } from "@/features/admin/actions";
import { listCategories, listServices } from "@/features/admin/queries";
import { parseServiceFilters } from "@/features/admin/schemas";

export const metadata: Metadata = { title: "Services" };

export default function ServicesPage({ searchParams }: PageProps<"/[lang]/admin/services">) {
  return (
    <>
      <PageHeader
        title="Services"
        description="Service categories and the services providers offer. Disabling a service removes it from search and stops new bookings."
      />
      <Suspense fallback={<PageLoading />}>
        <Categories />
      </Suspense>
      <Suspense fallback={<PageLoading />}>
        <Services searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Categories() {
  const categories = await listCategories();
  return (
    <Section title="Categories">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Category</TableHead>
            <TableHead>Services</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>
              <span className="sr-only">Action</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {categories.map((c) => (
            <TableRow key={c.id}>
              <TableCell className="font-medium">
                {c.name}
                {c.isHealthcare && (
                  <Badge variant="outline" className="ms-2">
                    Healthcare: credentials required
                  </Badge>
                )}
              </TableCell>
              <TableCell>{c.serviceCount}</TableCell>
              <TableCell>{c.isActive ? <Badge>Open</Badge> : <Badge variant="secondary">Closed</Badge>}</TableCell>
              <TableCell>
                <ActionButton
                  action={setCategoryActiveAction.bind(null, c.id, !c.isActive)}
                  size="sm"
                  variant="outline"
                  confirm={c.isActive ? `Close "${c.name}"? Providers cannot add new services in it.` : undefined}
                  success={c.isActive ? "Category closed." : "Category opened."}
                >
                  {c.isActive ? "Close" : "Open"}
                </ActionButton>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </Section>
  );
}

async function Services({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = parseServiceFilters(await searchParams);
  const result = await listServices(f);
  return (
    <>
      <FilterBar action="/admin/services">
        <FilterField id="q" label="Service title">
          <Input id="q" name="q" defaultValue={f.q} className="w-64" />
        </FilterField>
        <FilterField id="state" label="State">
          <NativeSelect id="state" name="state" defaultValue={f.state ?? ""}>
            <NativeSelectOption value="">Any</NativeSelectOption>
            <NativeSelectOption value="active">Active</NativeSelectOption>
            <NativeSelectOption value="inactive">Switched off by provider</NativeSelectOption>
            <NativeSelectOption value="disabled">Disabled by admin</NativeSelectOption>
          </NativeSelect>
        </FilterField>
      </FilterBar>
      {result.rows.length ? <ServiceTable rows={result.rows} /> : <p className="rounded-2xl border bg-card p-6 shadow-sm">No services match these filters.</p>}
      <Pagination basePath="/admin/services" page={result.page} pageCount={result.pageCount} total={result.total} params={{ q: f.q, state: f.state }} />
    </>
  );
}
