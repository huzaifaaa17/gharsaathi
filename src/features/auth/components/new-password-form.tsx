"use client";

import { useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Field, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { PasswordInput } from "@/components/shared/password-input";
import type { Dictionary } from "@/lib/i18n/dictionaries";
import { updatePasswordAction } from "../actions";
import { newPasswordSchema, type NewPasswordInput } from "../schemas";
import { PasswordChecklist } from "./password-checklist";

export function NewPasswordForm({ dict, errors }: { dict: Dictionary["auth"]; errors: Dictionary["errors"] }) {
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const form = useForm<NewPasswordInput>({
    resolver: zodResolver(newPasswordSchema),
    defaultValues: { password: "", confirmPassword: "" },
  });
  const value = useWatch({ control: form.control, name: "password" }) ?? "";
  const err = form.formState.errors;

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    startTransition(async () => {
      // Success redirects to the dashboard on the server.
      const result = await updatePasswordAction(values);
      if (result.ok) return;
      setFormError(errors[result.error]);
      const message = result.fieldErrors?.password?.[0];
      if (message) form.setError("password", { message });
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        {formError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        )}
        <Field data-invalid={!!err.password}>
          <FieldLabel htmlFor="password">{dict.password}</FieldLabel>
          <PasswordInput
            id="password"
            autoComplete="new-password"
            showLabel={dict.showPassword}
            hideLabel={dict.hidePassword}
            aria-invalid={!!err.password}
            aria-describedby="password-rules"
            {...form.register("password")}
          />
          <div id="password-rules">
            <PasswordChecklist value={value} rules={dict.passwordRules} />
          </div>
          <FieldError errors={[err.password]} />
        </Field>
        <Field data-invalid={!!err.confirmPassword}>
          <FieldLabel htmlFor="confirmPassword">{dict.confirmPassword}</FieldLabel>
          <PasswordInput
            id="confirmPassword"
            autoComplete="new-password"
            showLabel={dict.showPassword}
            hideLabel={dict.hidePassword}
            aria-invalid={!!err.confirmPassword}
            {...form.register("confirmPassword")}
          />
          <FieldError errors={[err.confirmPassword]} />
        </Field>
        <Button type="submit" size="lg" disabled={pending} className="w-full">
          {pending ? "…" : dict.savePassword}
        </Button>
      </FieldGroup>
    </form>
  );
}
