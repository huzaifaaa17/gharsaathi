import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { SECTIONS, SECTION_SLUGS } from "@/features/marketplace/search";
import { MarketplaceResults } from "@/features/marketplace/components/marketplace-results";

export const metadata: Metadata = {
  title: "Find help",
  description: "House helpers, nurses, physiotherapists and elderly carers whose identity was checked by GharSaathi staff.",
};

export default function FindPage({ searchParams }: PageProps<"/[lang]/find">) {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-5 sm:py-8">
      <PageHeader title="Find help" description="Every provider listed here has had their CNIC identity checked by GharSaathi staff. Healthcare providers also have approved qualifications." />
      <nav aria-label="Marketplace sections">
        <ul className="flex flex-wrap gap-2">
          {SECTION_SLUGS.map((s) => (
            <li key={s}>
              <Link href={`/find/${s}`} className="flex min-h-11 items-center rounded-full border px-4 text-sm font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
                {SECTIONS[s].title}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <Suspense fallback={<PageLoading />}>
        <MarketplaceResults section={null} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}
