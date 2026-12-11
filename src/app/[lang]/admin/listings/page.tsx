import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { FilterBar, FilterField, Pagination } from "@/features/admin/components/admin-ui";
import { ReasonForm } from "@/features/admin/components/reason-form";
import { setListingBlockedAction } from "@/features/admin/actions";
import { listListings } from "@/features/admin/queries";
import { parseListingFilters } from "@/features/admin/schemas";
import { formatKarachi } from "@/lib/i18n/format";

export const metadata: Metadata = { title: "Listings" };

export default function ListingsPage({ searchParams }: PageProps<"/[lang]/admin/listings">) {
  return (
    <>
      <PageHeader
        title="Listings"
        description="Provider profiles in the marketplace. Only identity-verified providers can be listed; blocking removes a profile from search and stops it being re-listed."
      />
      <Suspense fallback={<PageLoading />}>
        <Listings searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Listings({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const f = parseListingFilters(await searchParams);
  const result = await listListings(f);
  return (
    <>
      <FilterBar action="/admin/listings">
        <FilterField id="q" label="Provider name">
          <Input id="q" name="q" defaultValue={f.q} className="w-64" />
        </FilterField>
        <FilterField id="state" label="State">
          <NativeSelect id="state" name="state" defaultValue={f.state ?? ""}>
            <NativeSelectOption value="">Any</NativeSelectOption>
            <NativeSelectOption value="listed">Listed</NativeSelectOption>
            <NativeSelectOption value="unlisted">Not listed</NativeSelectOption>
            <NativeSelectOption value="blocked">Blocked by admin</NativeSelectOption>
          </NativeSelect>
        </FilterField>
      </FilterBar>
      {!result.rows.length ? (
        <p className="rounded-2xl border bg-card p-6 shadow-sm">No provider profiles match these filters.</p>
      ) : (
        <ul className="flex flex-col divide-y rounded-xl border">
          {result.rows.map((p) => (
            <li key={p.providerId} className="flex flex-col gap-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 flex-col">
                  <Link href={`/admin/users/${p.providerId}`} className="font-medium underline-offset-4 hover:underline">
                    {p.displayName}
                  </Link>
                  <span className="text-sm text-muted-foreground">{p.headline || "No headline"}</span>
                  <span className="text-xs text-muted-foreground">
                    {p.ratingCount ? `${p.ratingAvg.toFixed(1)} ★ (${p.ratingCount})` : "No reviews"}
                    {p.listedAt && ` · listed ${formatKarachi(p.listedAt, "d MMM yyyy")}`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {p.blockedAt ? <Badge variant="destructive">Blocked</Badge> : p.isListed ? <Badge>Listed</Badge> : <Badge variant="outline">Not listed</Badge>}
                  {p.isListed && (
                    <Link href={`/providers/${p.providerId}`} className="text-sm underline underline-offset-4">
                      Public profile
                    </Link>
                  )}
                </div>
              </div>
              {p.blockedAt && (
                <p className="text-sm text-muted-foreground">
                  Blocked {formatKarachi(p.blockedAt)}: {p.blockReason}
                </p>
              )}
              <details>
                <summary className="cursor-pointer text-sm font-medium">{p.blockedAt ? "Unblock" : "Block this listing"}</summary>
                <div className="mt-3">
                  {p.blockedAt ? (
                    <ReasonForm action={setListingBlockedAction.bind(null, p.providerId, false)} submitLabel="Unblock listing" success="Listing unblocked." />
                  ) : (
                    <ReasonForm
                      action={setListingBlockedAction.bind(null, p.providerId, true)}
                      submitLabel="Block listing"
                      variant="destructive"
                      success="Listing blocked."
                      description="The provider is told the reason. It is also kept in the audit log."
                    />
                  )}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
      <Pagination basePath="/admin/listings" page={result.page} pageCount={result.pageCount} total={result.total} params={{ q: f.q, state: f.state }} />
    </>
  );
}
