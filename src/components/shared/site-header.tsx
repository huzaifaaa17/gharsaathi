import { Suspense } from "react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { getCurrentUser } from "@/lib/auth/session";
import { signOutAction } from "@/features/auth/actions";
import { MessagesNavLink } from "@/features/messaging/components/messages-nav-link";
import { NotificationBell } from "@/features/notifications/components/notification-bell";
import { cn } from "@/lib/utils";
import { BrandMark } from "./brand-mark";
import { MobileMenu, type MenuLink } from "./mobile-menu";

type NavDict = Awaited<ReturnType<typeof getDictionary>>;

const linkClass = cn(buttonVariants({ variant: "ghost" }), "text-base");

export async function SiteHeader() {
  const dict = await getDictionary();
  return (
    <header className="sticky top-0 z-40 border-b bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/85">
      <div className="mx-auto flex h-18 w-full max-w-7xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4">
        <Link href="/" className="flex shrink-0 items-center gap-2 rounded-xl text-lg font-bold text-primary sm:gap-3 sm:text-xl">
          <BrandMark />
          <span className="max-[399px]:sr-only">{dict.brand.name}</span>
        </Link>
        <nav aria-label="Main" className="flex min-w-0 items-center gap-0.5 sm:gap-1 lg:gap-2">
          <Link href="/find" className={cn(linkClass, "hidden md:inline-flex")}>
            {dict.nav.findHelp}
          </Link>
          <Link href="/#how-it-works" className={cn(linkClass, "hidden lg:inline-flex")}>
            {dict.nav.howItWorks}
          </Link>
          <Suspense fallback={<GuestLinks dict={dict} />}>
            <AuthLinks dict={dict} />
          </Suspense>
        </nav>
      </div>
    </header>
  );
}

function GuestLinks({ dict }: { dict: NavDict }) {
  const links: MenuLink[] = [
    { href: "/", label: "Home", icon: "home" },
    { href: "/find", label: dict.nav.findHelp, icon: "search" },
    { href: "/#how-it-works", label: dict.nav.howItWorks, icon: "list" },
    { href: "/safety", label: "Safety & emergency help", icon: "safety" },
    { href: "/login", label: dict.nav.login, icon: "login" },
    { href: "/signup", label: dict.nav.signup, icon: "signup", highlight: true },
  ];
  return (
    <>
      <Link href="/login" className={cn(linkClass, "hidden md:inline-flex")}>
        {dict.nav.login}
      </Link>
      <Link href="/signup" className={cn(buttonVariants({ variant: "highlight" }), "hidden md:inline-flex")}>
        {dict.nav.signup}
      </Link>
      <MobileMenu links={links} signedIn={false} />
    </>
  );
}

async function AuthLinks({ dict }: { dict: NavDict }) {
  const user = await getCurrentUser();
  if (!user) return <GuestLinks dict={dict} />;
  const links: MenuLink[] = [
    { href: "/dashboard", label: dict.nav.dashboard, icon: "overview" },
    { href: "/find", label: dict.nav.findHelp, icon: "search" },
    { href: "/messages", label: "Messages", icon: "messages" },
    { href: "/notifications", label: "Notifications", icon: "notifications" },
    { href: "/account", label: dict.nav.account, icon: "profile" },
    { href: "/account/safety", label: "Blocked users & reports", icon: "blocked" },
    { href: "/safety", label: "Safety & emergency help", icon: "safety" },
    { href: "/", label: "Home", icon: "home" },
  ];
  return (
    <>
      <Link href="/dashboard" className={cn(linkClass, "hidden md:inline-flex")}>
        {dict.nav.dashboard}
      </Link>
      {/* Stays visible on phones so the live unread count is always in view. */}
      <MessagesNavLink userId={user.id} />
      <NotificationBell userId={user.id} />
      <Link href="/account" className={cn(linkClass, "hidden md:inline-flex")}>
        {dict.nav.account}
      </Link>
      <form action={signOutAction} className="hidden md:block">
        <button type="submit" className={buttonVariants({ variant: "outline" })}>
          {dict.nav.logout}
        </button>
      </form>
      <MobileMenu links={links} signedIn />
    </>
  );
}
