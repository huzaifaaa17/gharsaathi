import { cn } from "cn";

/** A grey placeholder block shown while content loads (motion is reduced for users who ask for it). */
function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="skeleton" aria-hidden className={cn("animate-pulse rounded-lg bg-muted motion-reduce:animate-none", className)} {...props} />;
}

export { Skeleton };
