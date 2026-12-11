import Link from "next/link";
import { ArrowRight, MapPin } from "lucide-react";
import { UserAvatar } from "@/components/shared/user-avatar";
import { formatPKR } from "@/lib/i18n/format";
import { PRICING_LABELS } from "@/features/services/labels";
import type { ProviderCard as Card } from "../queries";
import { Stars, VerificationBadges } from "./verification-badges";

const ROLE_LABEL = { house_helper: "House helper", nurse: "Nurse", physiotherapist: "Physiotherapist" } as Record<string, string>;

/** One provider in search results and on the home page. The whole card is one link target. */
export function ProviderCard({ p }: { p: Card }) {
  return (
    <article className="group relative flex h-full flex-col gap-4 rounded-2xl border bg-card p-5 shadow-sm transition-shadow focus-within:ring-3 focus-within:ring-ring/50 hover:shadow-md">
      <div className="flex items-start gap-4">
        <UserAvatar name={p.name} url={p.avatarUrl} />
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="text-lg font-semibold">
            <Link href={`/providers/${p.id}`} className="after:absolute after:inset-0 focus-visible:outline-none">
              {p.name}
            </Link>
          </h3>
          <p className="font-medium text-primary">{p.roles.map((r) => ROLE_LABEL[r]).filter(Boolean).join(" · ")}</p>
          <Stars avg={p.ratingAvg} count={p.ratingCount} />
        </div>
      </div>
      {p.headline && <p className="line-clamp-2">{p.headline}</p>}
      <VerificationBadges identityVerified={p.identityVerified} policeVerified={p.policeVerified} qualified={p.qualified} />
      <p className="flex items-center gap-1.5 text-muted-foreground">
        <MapPin aria-hidden className="size-5 shrink-0" />
        {[p.areaName, p.cityName].filter(Boolean).join(", ") || "Location not set"} · {p.yearsExperience} year{p.yearsExperience === 1 ? "" : "s"}{" "}
        experience
      </p>
      {(p.acceptsLiveIn || p.acceptsPermanent) && (
        <p className="text-sm text-muted-foreground">
          Open to {[p.acceptsPermanent && "permanent", p.acceptsLiveIn && "live-in"].filter(Boolean).join(" and ")} work
        </p>
      )}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t pt-4">
        {p.minPrice !== null && p.minPriceUnit ? (
          <span>
            <span className="text-sm text-muted-foreground">From </span>
            <span className="text-lg font-bold">{formatPKR(p.minPrice)}</span>{" "}
            <span className="text-sm text-muted-foreground">{PRICING_LABELS[p.minPriceUnit]}</span>
          </span>
        ) : (
          <span className="text-sm text-muted-foreground">Ask for a price</span>
        )}
        <span aria-hidden className="inline-flex items-center gap-1 font-semibold whitespace-nowrap text-primary group-hover:underline">
          View profile <ArrowRight className="size-4" />
        </span>
      </div>
    </article>
  );
}
