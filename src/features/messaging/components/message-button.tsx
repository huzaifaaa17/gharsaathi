"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { startConversationAction } from "../actions";

/** Opens the conversation with another user (redirects on success). */
export function MessageButton({ userId, label = "Message", variant = "outline" }: { userId: string; label?: string; variant?: "default" | "outline" }) {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant={variant}
      disabled={pending}
      onClick={() =>
        start(async () => {
          const r = await startConversationAction(userId);
          if (r && !r.ok) toast.error(r.error);
        })
      }
    >
      {pending ? "Opening…" : label}
    </Button>
  );
}
