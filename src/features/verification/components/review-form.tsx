"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { reviewIdentityAction } from "../actions";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { IDENTITY_REJECTION_REASONS, type IdentityRejectionReason, type REVIEW_DECISIONS } from "../schemas";

type Decision = (typeof REVIEW_DECISIONS)[number];

export function ReviewForm({ userId }: { userId: string }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [reason, setReason] = useState<IdentityRejectionReason | "">("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const decide = (decision: Decision) => {
    if (decision !== "verified" && !reason) {
      setError("Choose a rejection reason.");
      return;
    }
    if (decision !== "verified" && note.trim().length < 5) {
      setError("Give the user a reason (at least 5 characters).");
      return;
    }
    setError(null);
    startTransition(async () => {
      const result = await reviewIdentityAction({ userId, decision, note, reason: reason || undefined });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      toast.success(decision === "verified" ? "Marked as verified." : "Decision saved.");
      router.push("/admin/verifications/identity");
    });
  };

  return (
    <FieldGroup>
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Field>
        <FieldLabel htmlFor="reason">Reason (when not approving)</FieldLabel>
        <NativeSelect id="reason" value={reason} onChange={(e) => setReason(e.target.value as IdentityRejectionReason | "")} className="w-full">
          <NativeSelectOption value="">Choose a reason…</NativeSelectOption>
          {Object.entries(IDENTITY_REJECTION_REASONS).map(([value, label]) => (
            <NativeSelectOption key={value} value={value}>
              {label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <FieldDescription>About the documents only. Never record or infer anything about criminal history.</FieldDescription>
      </Field>
      <Field data-invalid={!!error}>
        <FieldLabel htmlFor="note">Note to the user</FieldLabel>
        <Textarea id="note" value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} rows={3} />
        <FieldDescription>Required when rejecting or asking for resubmission. The user will see it.</FieldDescription>
        <FieldError />
      </Field>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button onClick={() => decide("verified")} disabled={pending}>
          Approve — identity matches
        </Button>
        <Button variant="outline" onClick={() => decide("resubmission_required")} disabled={pending}>
          Ask for resubmission
        </Button>
        <Button variant="destructive" onClick={() => decide("rejected")} disabled={pending}>
          Reject
        </Button>
      </div>
    </FieldGroup>
  );
}
