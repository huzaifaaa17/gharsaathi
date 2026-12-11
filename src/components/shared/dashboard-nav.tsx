"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { NavIcon, type NavIconName } from "./nav-icons";

export type NavItem = { href: string; label: string; icon?: NavIconName; badge?: number };

/**
 * Dashboard section navigation. From `md` up it is a vertical sidebar list;
 * on phones it folds into one large "Dashboard menu" button showing the
 * current page, which opens the same list (no sideways scrolling).
 * The current page is marked with aria-current.
 */
export function DashboardNav({ items, label }: { items: readonly NavItem[]; label: string }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // The most specific matching item is the current one (/provider vs /provider/bookings).
  const current = items
    .filter((i) => pathname === i.href || pathname.startsWith(`${i.href}/`))
    .sort((a, b) => b.href.length - a.href.length)[0];
  const pending = items.reduce((n, i) => n + (i.badge ?? 0), 0);

  return (
    <nav aria-label={label} className="flex flex-col gap-2">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="dashboard-nav-list"
        onClick={() => setOpen((v) => !v)}
        className="flex min-h-14 w-full items-center justify-between gap-3 rounded-xl border bg-card px-4 text-start text-lg font-semibold shadow-sm md:hidden"
      >
        <span className="flex min-w-0 items-center gap-3">
          {current?.icon && <NavIcon name={current.icon} className="size-6 shrink-0 text-primary" />}
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="text-sm font-normal text-muted-foreground">{label} menu</span>
            <span className="truncate">{current?.label ?? "Choose a page"}</span>
          </span>
        </span>
        <span className="flex items-center gap-2">
          {pending > 0 && !open && <Badge n={pending} />}
          <ChevronDown aria-hidden className={cn("size-6 transition-transform", open && "rotate-180")} />
        </span>
      </button>
      <ul id="dashboard-nav-list" className={cn("flex-col gap-1 rounded-xl border bg-card p-2 shadow-sm md:flex md:border-0 md:bg-transparent md:p-0 md:shadow-none", open ? "flex" : "hidden")}>
        {items.map((item) => {
          const active = item.href === current?.href;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                onClick={() => setOpen(false)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex min-h-12 items-center gap-3 rounded-xl px-3 text-base font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  active ? "bg-primary text-primary-foreground hover:bg-primary/90" : "text-foreground",
                )}
              >
                {item.icon && <NavIcon name={item.icon} className={cn("size-5 shrink-0", active ? "" : "text-primary")} />}
                <span className="flex-1">{item.label}</span>
                {!!item.badge && <Badge n={item.badge} inverted={active} />}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

function Badge({ n, inverted }: { n: number; inverted?: boolean }) {
  return (
    <span className={cn("rounded-full px-2 py-0.5 text-sm font-semibold", inverted ? "bg-primary-foreground text-primary" : "bg-highlight text-highlight-foreground")}>
      {n > 99 ? "99+" : n}
      <span className="sr-only"> need attention</span>
    </span>
  );
}
