"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { PasswordInput } from "@/components/shared/password-input";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { cn } from "@/lib/utils";
import { signInWithEmailCodeAction, signInWithPasswordAction, signInWithPhoneCodeAction } from "../actions";
import {
  emailOtpLoginSchema,
  passwordLoginSchema,
  phoneOtpLoginSchema,
  type EmailOtpLoginInput,
  type PasswordLoginInput,
  type PhoneOtpLoginInput,
} from "../schemas";

type Method = "password" | "emailCode" | "phoneCode";
type Props = { dict: Dictionary["auth"]; errors: Dictionary["errors"]; next?: string; phoneEnabled: boolean };

export function LoginForm({ dict, errors, next, phoneEnabled }: Props) {
  const [method, setMethod] = useState<Method>("password");
  const methods: Method[] = phoneEnabled ? ["password", "emailCode", "phoneCode"] : ["password", "emailCode"];

  return (
    <div className="flex flex-col gap-6">
      <div role="group" aria-label={dict.methodLabel} className="grid gap-1 rounded-lg bg-muted p-1" style={{ gridTemplateColumns: `repeat(${methods.length}, 1fr)` }}>
        {methods.map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={method === m}
            onClick={() => setMethod(m)}
            className={cn(
              "min-h-11 rounded-md px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-ring",
              method === m ? "bg-background shadow-sm" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {dict.methods[m]}
          </button>
        ))}
      </div>
      {method === "password" && <PasswordLogin dict={dict} errors={errors} next={next} />}
      {method === "emailCode" && <EmailCodeLogin dict={dict} errors={errors} next={next} />}
      {method === "phoneCode" && phoneEnabled && <PhoneCodeLogin dict={dict} errors={errors} next={next} />}
    </div>
  );
}

type SubProps = Omit<Props, "phoneEnabled">;

function FormAlert({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <Alert variant="destructive" role="alert">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

const verifyHref = (next?: string) => (next ? `/verify-otp?next=${encodeURIComponent(next)}` : "/verify-otp");

function PasswordLogin({ dict, errors, next }: SubProps) {
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<PasswordLoginInput>({
    resolver: zodResolver(passwordLoginSchema),
    defaultValues: { email: "", password: "", next },
  });
  const err = form.formState.errors;

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      // Success redirects on the server; only failures come back.
      const result = await signInWithPasswordAction({ ...values, next });
      if (!result.ok) setFormError(errors[result.error]);
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <FormAlert message={formError} />
        <Field data-invalid={!!err.email}>
          <FieldLabel htmlFor="email">{dict.email}</FieldLabel>
          <Input id="email" type="email" autoComplete="email" inputMode="email" dir="ltr" aria-invalid={!!err.email} {...form.register("email")} />
          <FieldError errors={[err.email]} />
        </Field>
        <Field data-invalid={!!err.password}>
          <div className="flex items-center justify-between">
            <FieldLabel htmlFor="password">{dict.password}</FieldLabel>
            <Link href="/forgot-password" className="text-sm font-medium text-primary underline underline-offset-4">
              {dict.forgotPassword}
            </Link>
          </div>
          <PasswordInput
            id="password"
            autoComplete="current-password"
            showLabel={dict.showPassword}
            hideLabel={dict.hidePassword}
            aria-invalid={!!err.password}
            {...form.register("password")}
          />
          <FieldError errors={[err.password]} />
        </Field>
        <Button type="submit" size="lg" disabled={pending} className="w-full">
          {pending ? "…" : dict.loginButton}
        </Button>
      </FieldGroup>
    </form>
  );
}

function EmailCodeLogin({ dict, errors, next }: SubProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<EmailOtpLoginInput>({ resolver: zodResolver(emailOtpLoginSchema), defaultValues: { email: "" } });
  const err = form.formState.errors;

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const result = await signInWithEmailCodeAction(values);
      if (result.ok) router.push(verifyHref(next));
      else setFormError(errors[result.error]);
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <FormAlert message={formError} />
        <Field data-invalid={!!err.email}>
          <FieldLabel htmlFor="otp-email">{dict.email}</FieldLabel>
          <Input id="otp-email" type="email" autoComplete="email" inputMode="email" dir="ltr" aria-invalid={!!err.email} {...form.register("email")} />
          <FieldError errors={[err.email]} />
        </Field>
        <Button type="submit" size="lg" disabled={pending} className="w-full">
          {pending ? "…" : dict.sendCode}
        </Button>
      </FieldGroup>
    </form>
  );
}

function PhoneCodeLogin({ dict, errors, next }: SubProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<PhoneOtpLoginInput>({ resolver: zodResolver(phoneOtpLoginSchema), defaultValues: { phone: "" } });
  const err = form.formState.errors;

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      const result = await signInWithPhoneCodeAction(values);
      if (result.ok) router.push(verifyHref(next));
      else setFormError(errors[result.error]);
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <FormAlert message={formError} />
        <Field data-invalid={!!err.phone}>
          <FieldLabel htmlFor="otp-phone">{dict.phone}</FieldLabel>
          <Input id="otp-phone" type="tel" autoComplete="tel" inputMode="tel" placeholder="0300 1234567" dir="ltr" aria-invalid={!!err.phone} {...form.register("phone")} />
          <FieldDescription>{dict.phoneLoginHint}</FieldDescription>
          <FieldError errors={[err.phone]} />
        </Field>
        <Button type="submit" size="lg" disabled={pending} className="w-full">
          {pending ? "…" : dict.sendCode}
        </Button>
      </FieldGroup>
    </form>
  );
}
