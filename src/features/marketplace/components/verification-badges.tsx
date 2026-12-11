import { BadgeCheck, GraduationCap, ShieldCheck } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Verification badges. Wording is deliberate: identity documents are checked
 * by hand by GharSaathi staff (not an official NADRA check); "police
 * verification" means a certificate from an authority was confirmed by staff.
 * Only passed checks are shown; nothing is claimed for unverified providers.
 */
export function VerificationBadges({
  identityVerified,
  policeVerified,
  qualified,
  size = "sm",
}: {
  identityVerified: boolean;
  policeVerified: boolean;
  qualified: boolean;
  size?: "sm" | "md";
}) {
  const items = [
    identityVerified && { icon: BadgeCheck, text: "ID checked", long: "Identity (CNIC) documents checked by GharSaathi staff" },
    policeVerified && { icon: ShieldCheck, text: "Police verified", long: "Police verification certificate confirmed by GharSaathi staff" },
    qualified && { icon: GraduationCap, text: "Qualifications checked", long: "Professional qualifications approved by GharSaathi staff" },
  ].filter(Boolean) as { icon: typeof BadgeCheck; text: string; long: string }[];
  if (!items.length) return null;
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Verification">
      {items.map(({ icon: Icon, text, long }) => (
        <li
          key={text}
          title={long}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full bg-success-soft font-medium text-success",
            size === "sm" ? "px-2.5 py-1 text-sm" : "px-3 py-1.5 text-base",
          )}
        >
          <Icon aria-hidden className={size === "sm" ? "size-4" : "size-5"} />
          <span className="sr-only">{long}</span>
          <span aria-hidden>{text}</span>
        </li>
      ))}
    </ul>
  );
}

export function Stars({ avg, count }: { avg: number; count: number }) {
  if (!count) return <span className="text-sm text-muted-foreground">No reviews yet</span>;
  return (
    <span className="text-sm">
      <span aria-hidden className="text-highlight">
        ★
      </span>{" "}
      <span className="font-medium">{avg.toFixed(1)}</span>
      <span className="text-muted-foreground">
        {" "}
        ({count} review{count > 1 ? "s" : ""})
      </span>
      <span className="sr-only"> out of 5</span>
    </span>
  );
}
