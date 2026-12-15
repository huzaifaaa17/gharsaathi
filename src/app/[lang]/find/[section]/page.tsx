import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/shared/dashboard-shell";
import { PageLoading } from "@/components/shared/page-loading";
import { SECTIONS, SECTION_SLUGS, isSectionSlug } from "@/features/marketplace/search";
import { MarketplaceResults } from "@/features/marketplace/components/marketplace-results";

type Props = PageProps<"/[lang]/find/[section]">;

export function generateStaticParams() {
  return SECTION_SLUGS.map((section) => ({ section }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  if (!isSectionSlug(section)) return {};
  return { title: SECTIONS[section].title, description: SECTIONS[section].description };
}

export default function SectionPage({ params, searchParams }: Props) {
  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-5 sm:py-8">
      <Suspense fallback={<PageLoading />}>
        <Section params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Section({ params, searchParams }: Pick<Props, "params" | "searchParams">) {
  const { section } = await params;
  if (!isSectionSlug(section)) notFound();
  const s = SECTIONS[section];
  return (
    <>
      <nav aria-label="Breadcrumb" className="text-sm">
        <Link href="/find" className="text-primary underline-offset-4 hover:underline">
          Find help
        </Link>{" "}
        / <span aria-current="page">{s.title}</span>
      </nav>
      <PageHeader title={s.title} description={s.description} />
      <MarketplaceResults section={section} searchParams={searchParams} />
    </>
  );
}
