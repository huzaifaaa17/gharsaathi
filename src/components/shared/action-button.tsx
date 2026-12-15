"use client";

import { useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import type { ActionResult } from "@/lib/action-result";
import { looksDestructive, useConfirm } from "./confirm-dialog";

type Props = {
  /** A Server Action, usually bound to an id on the server: action.bind(null, id). */
  action: () => Promise<ActionResult<unknown>>;
  children: ReactNode;
  confirm?: string;
  /** Extra explanation shown under the confirmation title. */
  confirmDescription?: string;
  /** Text of the confirm button (default "Yes, continue"). */
  confirmLabel?: string;
  success?: string;
  variant?: "default" | "outline" | "secondary" | "ghost" | "destructive" | "link";
  size?: "default" | "sm";
  /** Navigate here after success instead of refreshing the current page. */
  redirectTo?: string;
  className?: string;
};

/** One-click Server Action with optional confirmation, a toast and a refresh. */
export function ActionButton({
  action,
  children,
  confirm,
  confirmDescription,
  confirmLabel,
  success,
  variant = "default",
  size = "default",
  redirectTo,
  className,
}: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const ask = useConfirm();
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={className}
      disabled={pending}
      aria-busy={pending}
      onClick={async () => {
        if (
          confirm &&
          !(await ask({
            title: confirm,
            description: confirmDescription,
            confirmLabel,
            destructive: looksDestructive(confirm) || variant === "destructive",
          }))
        )
          return;
        start(async () => {
          const result = await action();
          if (!result.ok) {
            toast.error(result.error);
            return;
          }
          if (success) toast.success(success);
          if (redirectTo) router.push(redirectTo);
          else router.refresh();
        });
      }}
    >
      {pending ? "Please wait…" : children}
    </Button>
  );
}
