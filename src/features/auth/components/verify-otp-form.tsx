"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { resendCodeAction, verifyOtpAction } from "../actions";

type Props = { dict: Dictionary["auth"]; errors: Dictionary["errors"]; next?: string; length: number };

export function VerifyOtpForm({ dict, errors, next, length }: Props) {
  const [token, setToken] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const submit = (code: string) => {
    if (code.length !== length || !/^\d+$/.test(code)) {
      setError(errors.invalidCode);
      return;
    }
    setError(null);
    startTransition(async () => {
      // On success the action redirects, so only failures return here.
      const result = await verifyOtpAction({ token: code, next });
      if (!result.ok) setError(errors[result.error]);
    });
  };

  const resend = () =>
    startTransition(async () => {
      const result = await resendCodeAction();
      setNotice(result.ok ? "✓" : null);
      if (!result.ok) setError(errors[result.error]);
    });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit(token);
      }}
      noValidate
    >
      <FieldGroup>
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        <Field data-invalid={!!error} className="items-center">
          <FieldLabel htmlFor="otp" className="sr-only">
            {dict.verifyTitle}
          </FieldLabel>
          <InputOTP
            id="otp"
            maxLength={length}
            inputMode="numeric"
            autoComplete="one-time-code"
            value={token}
            onChange={setToken}
            onComplete={submit}
            containerClassName="justify-center"
            dir="ltr"
          >
            <InputOTPGroup>
              {Array.from({ length }, (_, i) => (
                <InputOTPSlot key={i} index={i} className="size-10 text-lg sm:size-12 sm:text-xl" />
              ))}
            </InputOTPGroup>
          </InputOTP>
          <FieldError />
        </Field>
        <Button type="submit" size="lg" disabled={pending || token.length !== length} className="w-full">
          {pending ? "…" : dict.verify}
        </Button>
        <Button type="button" variant="ghost" onClick={resend} disabled={pending}>
          {dict.resend} {notice}
        </Button>
      </FieldGroup>
    </form>
  );
}
