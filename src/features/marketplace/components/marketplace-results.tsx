import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/shared/dashboard-shell";
import { getCities } from "@/features/locations/queries";
import { getServiceCategories } from "@/features/services/queries";
import { PRICING_UNITS, type PricingUnit } from "@/features/services/labels";
import { searchProviders } from "../queries";
import { getMyBlockedIds } from "@/features/safety/queries";
import { PAGE_SIZE, SECTIONS, filtersToQuery, parseFilters, type SectionSlug } from "../search";
import { ProviderCard } from "./provider-card";
import { SearchFilters } from "./search-filters";

type Raw = Record<string, string | string[] | undefined>;

/**
 * Filters + result grid for /find and /find/[section]. All filtering happens
 * in the search_providers RPC as the anonymous role, so only listed,
 * identity-verified, non-suspended providers can ever appear.
 */
export async function MarketplaceResults({ section, searchParams }: { section: SectionSlug | null; searchParams: Promise<Raw> }) {
  const filters = parseFilters(await searchParams);
  const [found, cities, categories, blocked] = await Promise.all([searchProviders(section, filters), getCities(), getServiceCategories(), getMyBlockedIds()]);
  // People the viewer blocked are left out of their results.
  const results = found.results.filter((r) => !blocked.has(r.id));
  const total = found.total - (found.results.length - results.length);

  const slugs: readonly string[] | null = section ? SECTIONS[section].services : null;
  const sectionCategories = slugs ? categories.filter((c) => slugs.includes(c.slug)) : categories;
  const units = PRICING_UNITS.filter((u) => sectionCategories.some((c) => c.allowedPricing.includes(u))) as PricingUnit[];
  const action = section ? `/find/${section}` : "/find";
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const from = total ? (filters.page - 1) * PAGE_SIZE + 1 : 0;
  const to = Math.min(total, filters.page * PAGE_SIZE);

  return (
    <div className="flex flex-col gap-6">
      <SearchFilters
        action={action}
        filters={filters}
        cities={cities}
        services={sectionCategories.map((c) => ({ slug: c.slug, name: c.name }))}
        units={units}
        showLongTerm={section === null || section === "house-helpers" || section === "elderly-care"}
        showQualified={section !== "house-helpers"}
      />
      <section aria-labelledby="results-heading" className="flex min-w-0 flex-col gap-4">
        <h2 id="results-heading" className="text-sm text-muted-foreground" aria-live="polite">
          {total ? `Showing ${from}–${to} of ${total} provider${total === 1 ? "" : "s"}` : "No providers found"}
        </h2>
        {results.length === 0 ? (
          <EmptyState title="No one matches these filters">
            Try a nearby area, a wider budget or another date.{" "}
            <Link href={action} className="text-primary underline-offset-4 hover:underline">
              Clear filters
            </Link>
          </EmptyState>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {results.map((p) => (
              <li key={p.id}>
                <ProviderCard p={p} />
              </li>
            ))}
          </ul>
        )}
        {pages > 1 && (
          <nav aria-label="Pages" className="flex items-center justify-between gap-2">
            {filters.page > 1 ? (
              <Link href={`${action}${filtersToQuery(filters, { page: filters.page - 1 })}`} className={buttonVariants({ variant: "outline" })} rel="prev">
                Previous
              </Link>
            ) : (
              <span />
            )}
            <span className="text-sm text-muted-foreground">
              Page {filters.page} of {pages}
            </span>
            {filters.page < pages ? (
              <Link href={`${action}${filtersToQuery(filters, { page: filters.page + 1 })}`} className={buttonVariants({ variant: "outline" })} rel="next">
                Next
              </Link>
            ) : (
              <span />
            )}
          </nav>
        )}
      </section>
    </div>
  );
}
