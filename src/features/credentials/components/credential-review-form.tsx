"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import type { CredentialType } from "@/features/onboarding/status";
import { reviewCredentialAction } from "../actions";
import { isRegistration, type CREDENTIAL_DECISIONS } from "../schemas";

type Decision = (typeof CREDENTIAL_DECISIONS)[number];

/**
 * Admin decision. "Approve" is a deliberate human action; for registrations the
 * admin must record how the number was checked with the council.
 */
export function CredentialReviewForm({
  credentialId,
  credentialType,
  mode,
}: {
  credentialId: string;
  credentialType: CredentialType;
  /** "decide" for pending, "revoke" for an approved credential. */
  mode: "decide" | "revoke";
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[] | undefined>>({});
  const [note, setNote] = useState("");
  const [method, setMethod] = useState("");
  const registration = isRegistration(credentialType);

  const decide = (decision: Decision) => {
    setError(null);
    setFieldErrors({});
    startTransition(async () => {
      const result = await reviewCredentialAction({ credentialId, credentialType, decision, note, verificationMethod: method });
      if (!result.ok) {
        setError(result.error);
        setFieldErrors(result.fieldErrors ?? {});
        return;
      }
      toast.success(decision === "verified" ? "Credential approved." : "Decision saved.");
      router.push("/admin/verifications/credentials");
    });
  };
  const fe = (k: string) => fieldErrors[k]?.[0];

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
          <Field data-invalid={!!fe("verificationMethod")}>
            <FieldLabel htmlFor="method">
              How did you check it?{registration ? "" : " (optional)"}
            </FieldLabel>
            <Textarea id="method" rows={2} maxLength={500} value={method} onChange={(e) => setMethod(e.target.value)} aria-invalid={!!fe("verificationMethod")} />
            <FieldDescription>
              {registration
                ? "Required for registrations, e.g. “Number found on the PNMC online register, name matches CNIC, checked 11 Dec”."
                : "e.g. “Degree matches transcript; institution confirmed by phone”."}
            </FieldDescription>
            {fe("verificationMethod") && <FieldError>{fe("verificationMethod")}</FieldError>}
          </Field>
          <Button onClick={() => decide("verified")} disabled={pending}>
            Approve credential
          </Button>
        </fieldset>
      )}

      <fieldset className="flex flex-col gap-4 rounded-2xl border bg-card p-5 shadow-sm">
        <legend className="px-1 font-medium">{mode === "revoke" ? "Withdraw approval" : "Return to provider"}</legend>
        <Field data-invalid={!!fe("note")}>
          <FieldLabel htmlFor="note">Note to the provider</FieldLabel>
          <Textarea id="note" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} aria-invalid={!!fe("note")} />
          <FieldDescription>Required. The provider sees this and can resubmit.</FieldDescription>
          {fe("note") && <FieldError>{fe("note")}</FieldError>}
        </Field>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button variant="outline" onClick={() => decide("resubmission_required")} disabled={pending}>
            Ask for resubmission
          </Button>
          <Button variant="destructive" onClick={() => decide("rejected")} disabled={pending}>
            {mode === "revoke" ? "Revoke" : "Reject"}
          </Button>
        </div>
      </fieldset>
    </FieldGroup>
  );
}
