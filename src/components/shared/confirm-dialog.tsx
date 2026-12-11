"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { AlertDialog } from "@base-ui/react/alert-dialog";
import { TriangleAlert } from "lucide-react";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ConfirmOptions = {
  title: string;
  description?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red confirm button for actions that remove, cancel or block something. */
  destructive?: boolean;
};

type Ask = (options: ConfirmOptions | string) => Promise<boolean>;
const ConfirmContext = createContext<Ask | null>(null);

/**
 * One accessible confirmation dialog for the whole app (replaces the browser's
 * small `confirm()` box): large text, plain-language buttons, focus is trapped
 * and Escape cancels. Use with `const confirm = useConfirm(); if (await confirm(...))`.
 */
export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const [open, setOpen] = useState(false);
  const resolver = useRef<((ok: boolean) => void) | null>(null);

  const ask = useCallback<Ask>((o) => {
    resolver.current?.(false);
    setOptions(typeof o === "string" ? { title: o } : o);
    setOpen(true);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const finish = (ok: boolean) => {
    resolver.current?.(ok);
    resolver.current = null;
    setOpen(false);
  };

  return (
    <ConfirmContext.Provider value={ask}>
      {children}
      <AlertDialog.Root open={open} onOpenChange={(next) => !next && finish(false)}>
        <AlertDialog.Portal>
          <AlertDialog.Backdrop className="fixed inset-0 z-50 bg-foreground/40 backdrop-blur-[2px] transition-opacity data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
          <AlertDialog.Popup className="fixed top-1/2 left-1/2 z-50 flex w-[min(92vw,30rem)] -translate-x-1/2 -translate-y-1/2 flex-col gap-4 rounded-2xl bg-card p-6 shadow-2xl ring-1 ring-border transition-all data-[ending-style]:scale-95 data-[ending-style]:opacity-0 data-[starting-style]:scale-95 data-[starting-style]:opacity-0">
            <div className="flex items-start gap-4">
              <span
                className={cn(
                  "flex size-12 shrink-0 items-center justify-center rounded-full",
                  options?.destructive ? "bg-destructive/10 text-destructive" : "bg-highlight-soft text-highlight-foreground",
                )}
              >
                <TriangleAlert aria-hidden className="size-6" />
              </span>
              <div className="flex flex-col gap-2">
                <AlertDialog.Title className="text-xl font-semibold">{options?.title}</AlertDialog.Title>
                {options?.description && <AlertDialog.Description className="text-muted-foreground">{options.description}</AlertDialog.Description>}
              </div>
            </div>
            <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              <AlertDialog.Close className={buttonVariants({ variant: "outline", size: "lg" })} onClick={() => finish(false)}>
                {options?.cancelLabel ?? "No, go back"}
              </AlertDialog.Close>
              <button
                type="button"
                className={cn(buttonVariants({ size: "lg" }), options?.destructive && "bg-destructive text-white hover:bg-destructive/90")}
                onClick={() => finish(true)}
              >
                {options?.confirmLabel ?? "Yes, continue"}
              </button>
            </div>
          </AlertDialog.Popup>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </ConfirmContext.Provider>
  );
}

/** Returns `confirm(options)`, resolving true only if the person chose to continue. */
export function useConfirm(): Ask {
  const ask = useContext(ConfirmContext);
  // Outside the provider (e.g. isolated unit tests) fall back to the native dialog.
  return ask ?? (async (o) => window.confirm(typeof o === "string" ? o : o.title));
}

/** Words that make a confirmation "destructive" (red button) when callers pass a plain string. */
export const looksDestructive = (text: string) => /\b(cancel|remove|delete|revoke|suspend|block|withdraw|close|end|reject|disable|not selected)\b/i.test(text);
