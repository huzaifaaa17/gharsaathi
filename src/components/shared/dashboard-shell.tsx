import type { ReactNode } from "react";
import Link from "next/link";
import { CircleAlert, Inbox } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { DashboardNav, type NavItem } from "./dashboard-nav";
import { UserAvatar } from "./user-avatar";

/**
 * Dashboard frame shared by every role: a white sidebar card (who you are,
 * then the section list) and the page content. On phones the sidebar becomes
 * a compact card with a "menu" button above the content.
 */
export function DashboardShell({
  title,
  nav,
  user,
  children,
}: {
  title: string;
  nav: readonly NavItem[];
  user?: { name: string; avatarUrl?: string | null; subtitle?: string };
  children: ReactNode;
}) {
  return (
    <div className="mx-auto grid w-full max-w-7xl grid-cols-[minmax(0,1fr)] gap-6 px-4 py-6 md:grid-cols-[16rem_minmax(0,1fr)] md:py-10 lg:gap-10">
      <aside className="flex min-w-0 flex-col gap-4 md:self-start md:rounded-2xl md:border md:bg-card md:p-4 md:shadow-sm">
        <div className="flex items-center gap-3 md:border-b md:pb-4">
          {user && <UserAvatar name={user.name} url={user.avatarUrl ?? null} size="sm" className="size-12" />}
          <div className="flex min-w-0 flex-col">
            <span className="text-sm font-medium tracking-wide text-highlight-foreground uppercase">{title}</span>
            {user && <span className="truncate text-lg font-semibold">{user.name}</span>}
            {user?.subtitle && <span className="truncate text-sm text-muted-foreground">{user.subtitle}</span>}
          </div>
        </div>
        <DashboardNav items={nav} label={title} />
      </aside>
      <div className="flex min-w-0 flex-col gap-6">{children}</div>
    </div>
  );
}

/** Page heading used inside dashboards and the marketplace. */
export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-bold text-primary sm:text-4xl">{title}</h1>
        {description && <div className="max-w-prose text-lg text-muted-foreground">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}

/** Friendly "nothing here yet" panel, with an optional next step. */
export function EmptyState({
  title,
  children,
  action,
  icon: Icon = Inbox,
}: {
  title: string;
  children?: ReactNode;
  action?: { href: string; label: string };
  icon?: typeof Inbox;
}) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed bg-card px-6 py-10 text-center">
      <span className="flex size-14 items-center justify-center rounded-full bg-primary-soft text-primary">
        <Icon aria-hidden className="size-7" />
      </span>
      <p className="text-lg font-semibold">{title}</p>
      {children && <div className="max-w-md text-muted-foreground">{children}</div>}
      {action && (
        <Link href={action.href} className={buttonVariants({ className: "mt-2" })}>
          {action.label}
        </Link>
      )}
    </div>
  );
}

/** Inline error panel for a section that could not load (the rest of the page keeps working). */
export function ErrorState({ title = "This could not be loaded", children }: { title?: string; children?: ReactNode }) {
  return (
    <div role="alert" className="flex items-start gap-3 rounded-2xl border border-destructive/30 bg-destructive/5 p-5">
      <CircleAlert aria-hidden className="mt-0.5 size-6 shrink-0 text-destructive" />
      <div className="flex flex-col gap-1">
        <p className="font-semibold">{title}</p>
        <div className="text-muted-foreground">{children ?? "Please refresh the page. If it keeps happening, try again in a few minutes."}</div>
      </div>
    </div>
  );
}
