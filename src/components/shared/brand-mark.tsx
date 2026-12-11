import { House } from "lucide-react";
import { cn } from "@/lib/utils";

/** The GharSaathi mark: a white house on a deep-teal tile with an orange dot. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span className={cn("relative inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground", className)} aria-hidden>
      <House className="size-5" />
      <span className="absolute -top-0.5 -right-0.5 size-3 rounded-full bg-highlight ring-2 ring-background" />
    </span>
  );
}
