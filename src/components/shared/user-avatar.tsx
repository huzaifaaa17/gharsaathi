import { cn } from "@/lib/utils";

const SIZES = { sm: "size-10 text-sm", md: "size-16 text-lg", lg: "size-24 text-2xl" } as const;

/**
 * Profile photo with an initials fallback. Uses a plain <img>: avatars come
 * from the public storage bucket (local or hosted Supabase), are already small,
 * and the local stack serves them from a private IP that next/image refuses.
 */
export function UserAvatar({
  name,
  url,
  size = "md",
  className,
}: {
  name: string;
  url: string | null;
  size?: keyof typeof SIZES;
  className?: string;
}) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className={cn("shrink-0 rounded-full border object-cover", SIZES[size], className)} loading="lazy" />
  ) : (
    <span
      aria-hidden
      className={cn("flex shrink-0 items-center justify-center rounded-full bg-primary/10 font-semibold text-primary", SIZES[size], className)}
    >
      {initials || "?"}
    </span>
  );
}
