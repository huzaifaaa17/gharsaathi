import { Skeleton } from "@/components/ui/skeleton";

/**
 * Loading placeholder for a page or section. Screen readers hear "Loading…"
 * once; sighted users see the shape of the content that is coming.
 */
export function PageLoading({ variant = "list" }: { variant?: "list" | "cards" | "detail" | "form" }) {
  return (
    <div role="status" aria-live="polite" className="flex w-full flex-col gap-5 py-2">
      <span className="sr-only">Loading…</span>
      {variant === "cards" ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <CardSkeleton key={i} />
          ))}
        </div>
      ) : variant === "detail" ? (
        <>
          <Skeleton className="h-9 w-2/3 max-w-md" />
          <Skeleton className="h-40 w-full rounded-2xl" />
          <Skeleton className="h-28 w-full rounded-2xl" />
        </>
      ) : variant === "form" ? (
        <div className="flex max-w-xl flex-col gap-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex flex-col gap-2">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-11 w-full" />
            </div>
          ))}
          <Skeleton className="h-11 w-40" />
        </div>
      ) : (
        <>
          <Skeleton className="h-8 w-56" />
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="flex items-center gap-4 rounded-2xl border bg-card p-4">
              <Skeleton className="size-12 shrink-0 rounded-full" />
              <div className="flex flex-1 flex-col gap-2">
                <Skeleton className="h-5 w-1/3" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}

export function CardSkeleton() {
  return (
    <div className="flex flex-col gap-3 rounded-2xl border bg-card p-5">
      <div className="flex items-center gap-3">
        <Skeleton className="size-14 rounded-full" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-5 w-2/3" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </div>
      <Skeleton className="h-4 w-full" />
      <Skeleton className="h-4 w-4/5" />
      <Skeleton className="h-8 w-1/2" />
    </div>
  );
}

/** Full dashboard frame placeholder (sidebar + content) for section layouts. */
export function DashboardLoading() {
  return (
    <div role="status" aria-live="polite" className="mx-auto grid w-full max-w-7xl grid-cols-[minmax(0,1fr)] gap-6 px-4 py-6 md:grid-cols-[16rem_minmax(0,1fr)] md:py-10">
      <span className="sr-only">Loading…</span>
      <div className="hidden flex-col gap-2 rounded-2xl border bg-card p-4 md:flex">
        <Skeleton className="mb-3 h-12 w-full" />
        {Array.from({ length: 7 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
      <Skeleton className="h-12 w-full rounded-2xl md:hidden" />
      <div className="flex flex-col gap-5">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 sm:grid-cols-3">
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
          <Skeleton className="h-28 rounded-2xl" />
        </div>
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    </div>
  );
}
