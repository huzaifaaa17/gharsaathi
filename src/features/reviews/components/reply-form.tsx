"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { replyToReviewAction } from "../actions";

/** Write, edit or remove a public reply to a review. */
export function ReplyForm({ reviewId, initial }: { reviewId: string; initial: string | null }) {
  const id = useId();
  const router = useRouter();
  const [editing, setEditing] = useState(!initial);
  const [text, setText] = useState(initial ?? "");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const save = (value: string) =>
    start(async () => {
      setError(null);
      const r = await replyToReviewAction({ reviewId, reply: value });
      if (!r.ok) {
        setError(r.fieldErrors?.reply?.[0] ?? r.error);
        return;
      }
      toast.success(value.trim() ? "Reply published." : "Reply removed.");
      setEditing(!value.trim());
      router.refresh();
    });

  if (!editing) {
    return (
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
          Edit reply
        </Button>
        <Button size="sm" variant="ghost" disabled={pending} onClick={() => save("")}>
          Remove reply
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={`${id}-reply`}>Your public reply</Label>
      <Textarea
        id={`${id}-reply`}
        rows={3}
        maxLength={1000}
        value={text}
        onChange={(e) => setText(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={`${id}-hint`}
      />
      <p id={`${id}-hint`} className={error ? "text-sm font-medium text-destructive" : "text-sm text-muted-foreground"} role={error ? "alert" : undefined}>
        {error ?? "Everyone can read your reply on your profile. Be polite and do not share phone numbers, addresses or CNIC numbers."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" disabled={pending || !text.trim()} onClick={() => save(text)}>
          Publish reply
        </Button>
        {initial && (
          <Button size="sm" variant="ghost" onClick={() => { setText(initial); setEditing(false); }}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}
