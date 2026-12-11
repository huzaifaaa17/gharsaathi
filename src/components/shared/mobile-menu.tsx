"use client";

import { useState } from "react";
import Link from "next/link";
import { Dialog } from "@base-ui/react/dialog";
import { Menu, X } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { signOutAction } from "@/features/auth/actions";
import { NavIcon, type NavIconName } from "./nav-icons";

export type MenuLink = { href: string; label: string; icon: NavIconName; highlight?: boolean };

/**
 * Phone navigation: one big "Menu" button that opens a full-height panel with
 * large, labelled links (easier than tiny icons for older users). Closes on
 * navigation, on Escape and on the close button.
 */
export function MobileMenu({ links, signedIn }: { links: MenuLink[]; signedIn: boolean }) {
  const [open, setOpen] = useState(false);

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger className={cn(buttonVariants({ variant: "outline" }), "gap-1.5 px-3 md:hidden")} aria-label="Open menu">
        <Menu aria-hidden className="size-5" />
        Menu
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-foreground/40 transition-opacity data-[ending-style]:opacity-0 data-[starting-style]:opacity-0 md:hidden" />
        <Dialog.Popup className="fixed inset-y-0 end-0 z-50 flex w-[min(88vw,22rem)] flex-col gap-2 overflow-y-auto bg-card p-5 shadow-2xl transition-transform data-[ending-style]:translate-x-full data-[starting-style]:translate-x-full md:hidden">
          <div className="mb-2 flex items-center justify-between">
            <Dialog.Title className="text-xl font-bold text-primary">Menu</Dialog.Title>
            <Dialog.Close className={buttonVariants({ variant: "ghost", size: "icon" })} aria-label="Close menu">
              <X aria-hidden className="size-6" />
            </Dialog.Close>
          </div>
          <nav aria-label="Main menu">
            <ul className="flex flex-col gap-1">
              {links.map((l) => {
                return (
                  <li key={l.href}>
                    <Link
                      href={l.href}
                      onClick={() => setOpen(false)}
                      className={cn(
                        "flex min-h-14 items-center gap-3 rounded-xl px-4 text-lg font-medium transition-colors hover:bg-muted",
                        l.highlight && "bg-highlight text-highlight-foreground hover:bg-highlight/90",
                      )}
                    >
                      <NavIcon name={l.icon} className="size-6" />
                      {l.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
          {signedIn && (
            <form action={signOutAction} className="mt-auto border-t pt-4">
              <button type="submit" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "w-full")}>
                <NavIcon name="logout" className="size-5" />
                Log out
              </button>
            </form>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
