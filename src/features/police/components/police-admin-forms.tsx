"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { requestPoliceVerificationAction, reviewPoliceVerificationAction } from "../actions";
import { POLICE_REJECTION_REASONS, REJECTION_REASON_LABELS, type PoliceRejectionReason } from "../status";

type FieldErrors = Record<string, string[] | undefined>;

/**
 * Admin decision on submitted police evidence. "Completed" is only allowed
 * after the admin has confirmed the certificate with the issuing authority,
 * and they must record how; the database enforces the same rule.
 */
export function PoliceReviewForm({
  providerId,
  mode,
  defaultExpiresOn,
}: {
  providerId: string;
  /** "decide" for a submitted record, "revoke" for a completed one. */
  mode: "decide" | "revoke";
  defaultExpiresOn: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [confirmationMethod, setConfirmationMethod] = useState("");
  const [expiresOn, setExpiresOn] = useState(defaultExpiresOn ?? "");
  const [reason, setReason] = useState<PoliceRejectionReason | "">("");
  const [note, setNote] = useState("");

  const decide = (decision: "completed" | "rejected") => {
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result = await reviewPoliceVerificationAction({
        providerId,
        decision,
        confirmationMethod,
        rejectionReason: reason || undefined,
        note,
        expiresOn,
      });
      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }
      toast.success(decision === "completed" ? "Marked as police verified." : "Decision saved.");
      router.push("/admin/verifications/police");
    });
  };

  const fe = (name: string) => fieldErrors[name]?.[0];

  return (
    <FieldGroup>
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {mode === "decide" && (
        <fieldset className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-sm">
          <legend className="px-1 font-medium">Approve</legend>
          <Field data-invalid={!!fe("confirmationMethod")}>
            <FieldLabel htmlFor="confirmation">How did you confirm it with the issuing authority?</FieldLabel>
            <Textarea
              id="confirmation"
              rows={2}
              maxLength={500}
              value={confirmationMethod}
              onChange={(e) => setConfirmationMethod(e.target.value)}
              aria-invalid={!!fe("confirmationMethod")}
            />
            <FieldDescription>
              e.g. &ldquo;Checked reference on the Punjab Police online verification portal on 11 Dec&rdquo;. Looking at the
              document alone is not enough.
            </FieldDescription>
            {fe("confirmationMethod") && <FieldError>{fe("confirmationMethod")}</FieldError>}
          </Field>
          <Field data-invalid={!!fe("expiresOn")}>
            <FieldLabel htmlFor="expires">Valid until (optional)</FieldLabel>
            <Input id="expires" type="date" value={expiresOn} onChange={(e) => setExpiresOn(e.target.value)} aria-invalid={!!fe("expiresOn")} />
            {fe("expiresOn") && <FieldError>{fe("expiresOn")}</FieldError>}
          </Field>
          <Button onClick={() => decide("completed")} disabled={pending}>
            Mark police verified
          </Button>
        </fieldset>
      )}

      <fieldset className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-sm">
        <legend className="px-1 font-medium">{mode === "revoke" ? "Revoke" : "Reject"}</legend>
        <Field data-invalid={!!fe("rejectionReason")}>
          <FieldLabel htmlFor="reason">Reason</FieldLabel>
          <NativeSelect
            id="reason"
            value={reason}
            onChange={(e) => setReason(e.target.value as PoliceRejectionReason | "")}
            aria-invalid={!!fe("rejectionReason")}
          >
            <NativeSelectOption value="">Choose…</NativeSelectOption>
            {POLICE_REJECTION_REASONS.map((r) => (
              <NativeSelectOption key={r} value={r}>
                {REJECTION_REASON_LABELS[r]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <FieldDescription>Reasons describe the document, never the person.</FieldDescription>
          {fe("rejectionReason") && <FieldError>{fe("rejectionReason")}</FieldError>}
        </Field>
        <Field data-invalid={!!fe("note")}>
          <FieldLabel htmlFor="note">Note to the provider</FieldLabel>
          <Textarea id="note" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} aria-invalid={!!fe("note")} />
          {fe("note") && <FieldError>{fe("note")}</FieldError>}
        </Field>
        <Button variant="destructive" onClick={() => decide("rejected")} disabled={pending}>
          {mode === "revoke" ? "Revoke police verification" : "Reject evidence"}
        </Button>
      </fieldset>
    </FieldGroup>
  );
}

export function RequestPoliceButton({ providerId }: { providerId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const result = await requestPoliceVerificationAction({ providerId });
          if (!result.ok) return void toast.error(result.error);
          toast.success("Request sent.");
          router.refresh();
        })
      }
    >
      Request
    </Button>
  );
}
