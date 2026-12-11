import type { Metadata } from "next";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/shared/dashboard-shell";
import { UserAvatar } from "@/components/shared/user-avatar";
import { requireRole } from "@/lib/auth/session";
import { getMyFavourites } from "@/features/favourites/queries";
import { FavouriteButton } from "@/features/favourites/components/favourite-button";
import { Suspense } from "react";
import { PageLoading } from "@/components/shared/page-loading";

export const metadata: Metadata = { title: "Favourites" };

export default function FavouritesPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <FavouritesPageContent />
    </Suspense>
  );
}

async function FavouritesPageContent() {
  await requireRole(["customer"]);
  const favourites = await getMyFavourites();
  return (
    <>
      <PageHeader title="Favourites" description="Providers you saved. Only you can see this list." />
      {favourites.length === 0 ? (
        <EmptyState title="No favourites yet">
          Tap the heart on a provider&apos;s profile to save them here.{" "}
          <Link href="/find" className="text-primary underline-offset-4 hover:underline">
            Find help
          </Link>
        </EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {favourites.map((f) => (
            <li key={f.providerId} className="flex items-center gap-3 rounded-2xl border bg-card p-5 shadow-sm">
              <UserAvatar name={f.name} url={f.avatarUrl} />
              <div className="flex min-w-0 flex-1 flex-col">
                <p className="truncate font-medium">{f.name}</p>
                <p className="truncate text-sm text-muted-foreground">
                  {f.available ? [f.headline, f.areaName].filter(Boolean).join(" · ") : "Not available right now"}
                </p>
                {f.available && (
                  <Link href={`/providers/${f.providerId}`} className={buttonVariants({ variant: "link", size: "sm", className: "h-auto w-fit p-0" })}>
                    View profile
                  </Link>
                )}
              </div>
              <FavouriteButton providerId={f.providerId} saved />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
