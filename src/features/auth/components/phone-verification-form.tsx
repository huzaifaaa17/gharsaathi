"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { confirmPhoneVerificationAction, startPhoneVerificationAction } from "../actions";

/** Two-step SMS confirmation of the account phone (only rendered when SMS is configured). */
export function PhoneVerificationForm({
  initialPhone,
  dict,
  authDict,
  errors,
}: {
  initialPhone: string;
  dict: Dictionary["account"];
  authDict: Dictionary["auth"];
  errors: Dictionary["errors"];
}) {
  const router = useRouter();
  const [phone, setPhone] = useState(initialPhone);
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const send = () =>
    startTransition(async () => {
      setError(null);
      const result = await startPhoneVerificationAction({ phone });
      if (result.ok) setSent(true);
      else setError(errors[result.error]);
    });

  const confirm = () =>
    startTransition(async () => {
      setError(null);
      const result = await confirmPhoneVerificationAction({ phone, token: code });
      if (result.ok) {
        setSent(false);
        router.refresh();
      } else setError(errors[result.error]);
    });

  return (
    <FieldGroup>
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      <Field>
        <FieldLabel htmlFor="verify-phone">{authDict.phone}</FieldLabel>
        <Input id="verify-phone" type="tel" inputMode="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} />
      </Field>
      {!sent ? (
        <Button type="button" onClick={send} disabled={pending}>
          {dict.sendSms}
        </Button>
      ) : (
        <>
          <Field>
            <FieldLabel htmlFor="sms-code">{authDict.verifyTitle}</FieldLabel>
            <Input
              id="sms-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              dir="ltr"
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            />
          </Field>
          <Button type="button" onClick={confirm} disabled={pending || code.length !== 6}>
            {dict.confirmSms}
          </Button>
        </>
      )}
    </FieldGroup>
  );
}
