"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { PasswordInput } from "@/components/shared/password-input";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { signUpAction } from "../actions";
import { SIGNUP_ROLES, signupSchema, type SignupInput } from "../schemas";
import { PasswordChecklist } from "./password-checklist";

type Props = { dict: Dictionary["auth"]; errors: Dictionary["errors"] };

export function SignupForm({ dict, errors }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);

  const form = useForm<SignupInput>({
    resolver: zodResolver(signupSchema),
    defaultValues: {
      displayName: "",
      email: "",
      phone: "",
      role: "customer",
      password: "",
      confirmPassword: "",
      acceptTerms: false as unknown as true,
    },
  });
  const passwordValue = useWatch({ control: form.control, name: "password" }) ?? "";

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      // On success the action either redirects (already signed in) or returns ok (code sent).
      const result = await signUpAction(values);
      if (result.ok) {
        router.push("/verify-otp");
        return;
      }
      // Field problems are shown on the field itself; only other errors get the banner.
      setFormError(result.fieldErrors ? null : errors[result.error]);
      for (const [name, messages] of Object.entries(result.fieldErrors ?? {})) {
        if (messages?.[0]) form.setError(name as keyof SignupInput, { message: messages[0] });
      }
    });
  });

  const fieldError = (name: keyof SignupInput) => form.formState.errors[name];

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        {formError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        )}

        <Controller
          control={form.control}
          name="role"
          render={({ field, fieldState }) => (
            <FieldSet data-invalid={fieldState.invalid}>
              <FieldLegend variant="label">{dict.roleLabel}</FieldLegend>
              <RadioGroup value={field.value} onValueChange={(v) => field.onChange(v)} name={field.name}>
                {SIGNUP_ROLES.map((role) => (
                  <FieldLabel key={role} htmlFor={`role-${role}`} className="cursor-pointer">
                    <Field orientation="horizontal">
                      <RadioGroupItem id={`role-${role}`} value={role} />
                      <span className="text-base">{dict.roles[role]}</span>
                    </Field>
                  </FieldLabel>
                ))}
              </RadioGroup>
              <FieldError errors={[fieldState.error]} />
            </FieldSet>
          )}
        />

        <Field data-invalid={!!fieldError("displayName")}>
          <FieldLabel htmlFor="displayName">{dict.fullName}</FieldLabel>
          <Input id="displayName" autoComplete="name" aria-invalid={!!fieldError("displayName")} {...form.register("displayName")} />
          <FieldError errors={[fieldError("displayName")]} />
        </Field>

        <Field data-invalid={!!fieldError("email")}>
          <FieldLabel htmlFor="email">{dict.email}</FieldLabel>
          <Input id="email" type="email" autoComplete="email" inputMode="email" dir="ltr" aria-invalid={!!fieldError("email")} {...form.register("email")} />
          <FieldError errors={[fieldError("email")]} />
        </Field>

        <Field data-invalid={!!fieldError("phone")}>
          <FieldLabel htmlFor="phone">{dict.phone}</FieldLabel>
          <Input id="phone" type="tel" autoComplete="tel" inputMode="tel" placeholder="0300 1234567" dir="ltr" aria-invalid={!!fieldError("phone")} {...form.register("phone")} />
          <FieldDescription>{dict.phoneHint}</FieldDescription>
          <FieldError errors={[fieldError("phone")]} />
        </Field>

        <Field data-invalid={!!fieldError("password")}>
          <FieldLabel htmlFor="password">{dict.password}</FieldLabel>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            showLabel={dict.showPassword}
            hideLabel={dict.hidePassword}
            aria-invalid={!!fieldError("password")}
            aria-describedby="password-rules"
            {...form.register("password")}
          />
          <div id="password-rules">
            <PasswordChecklist value={passwordValue} rules={dict.passwordRules} />
          </div>
          <FieldError errors={[fieldError("password")]} />
        </Field>

        <Field data-invalid={!!fieldError("confirmPassword")}>
          <FieldLabel htmlFor="confirmPassword">{dict.confirmPassword}</FieldLabel>
          <PasswordInput
            id="confirmPassword"
            autoComplete="new-password"
            showLabel={dict.showPassword}
            hideLabel={dict.hidePassword}
            aria-invalid={!!fieldError("confirmPassword")}
            {...form.register("confirmPassword")}
          />
          <FieldError errors={[fieldError("confirmPassword")]} />
        </Field>

        <Controller
          control={form.control}
          name="acceptTerms"
          render={({ field, fieldState }) => (
            <Field orientation="horizontal" data-invalid={fieldState.invalid}>
              <Checkbox
                id="acceptTerms"
                checked={field.value === true}
                onCheckedChange={(checked) => field.onChange(checked === true)}
                aria-invalid={fieldState.invalid}
              />
              <FieldContent>
                <FieldLabel htmlFor="acceptTerms" className="font-normal">
                  {dict.acceptTerms}
                </FieldLabel>
                <FieldError errors={[fieldState.error]} />
              </FieldContent>
            </Field>
          )}
        />

        <Button type="submit" size="lg" disabled={pending} className="w-full">
          {pending ? "…" : dict.createAccount}
        </Button>
      </FieldGroup>
    </form>
  );
}
