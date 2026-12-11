import Link from "next/link";
import { Phone, Siren } from "lucide-react";
import { cn } from "@/lib/utils";
import { EMERGENCY_CONTACTS, telHref } from "../emergency";

/** Large tap-to-call list of Pakistani emergency numbers. */
export function EmergencyContacts({ className }: { className?: string }) {
  return (
    <ul className={cn("grid gap-3 sm:grid-cols-2", className)}>
      {EMERGENCY_CONTACTS.map((c) => (
        <li key={c.number}>
          <a
            href={telHref(c.number)}
            className="flex items-center gap-4 rounded-2xl border bg-card p-4 no-underline shadow-sm transition-colors hover:border-destructive/50 hover:bg-destructive/5"
          >
            <span className="flex min-w-16 flex-col items-center rounded-xl bg-destructive px-3 py-2 text-2xl font-bold text-white">{c.number}</span>
            <span className="flex min-w-0 flex-col">
              <span className="font-semibold text-foreground">{c.name}</span>
              <span className="text-sm text-muted-foreground">{c.when}</span>
              <span className="text-xs text-muted-foreground">{c.area}</span>
            </span>
            <Phone aria-hidden className="ms-auto size-5 shrink-0 text-muted-foreground" />
            <span className="sr-only">Call {c.number}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/** Small banner for bookings and chats: emergency first, then safety tips. */
export function SafetyNotice({ className }: { className?: string }) {
  return (
    <aside aria-label="Safety" className={cn("flex items-start gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-4", className)}>
      <Siren aria-hidden className="mt-0.5 size-5 shrink-0 text-destructive" />
      <p className="text-sm">
        <strong>In an emergency</strong> call{" "}
        <a href={telHref("15")} className="font-semibold">
          Police 15
        </a>{" "}
        or{" "}
        <a href={telHref("1122")} className="font-semibold">
          Rescue 1122
        </a>
        . GharSaathi is not an emergency service.{" "}
        <Link href="/safety" prefetch={false} className="font-semibold">
          Safety guidelines
        </Link>
      </p>
    </aside>
  );
}
