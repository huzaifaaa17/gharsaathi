"use client";

import { useId } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { useActionForm } from "@/components/shared/use-action-form";
import type { ActionResult } from "@/lib/action-result";
import { reasonSchema, type ReasonInput } from "../schemas";
import { useConfirm } from "@/components/shared/confirm-dialog";

type Props = {
  /** A Server Action with its target bound on the server: action.bind(null, id, flag). */
  action: (input: ReasonInput) => Promise<ActionResult>;
  submitLabel: string;
  label?: string;
  description?: string;
  success: string;
  /** Asked in a confirmation dialog before submitting (for irreversible or user-facing changes). */
  confirm?: string;
  variant?: "default" | "outline" | "destructive" | "secondary";
};

/**
 * A sensitive admin action that needs a written reason. The reason is stored
 * in the audit log (and, where the database function says so, shown to the
 * affected user).
 */
export function ReasonForm({ action, submitLabel, label = "Reason", description, success, confirm, variant = "default" }: Props) {
  const id = useId();
  const ask = useConfirm();
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: reasonSchema,
    defaultValues: { reason: "" },
    action,
    success,
    resetOnSuccess: true,
  });
  return (
    <form
      noValidate
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (confirm && !(await ask({ title: confirm, destructive: variant === "destructive", confirmLabel: submitLabel }))) return;
        void onSubmit();
      }}
    >
      {formError && !errors.reason && (
        <Alert variant="destructive">
          <AlertDescription role="alert">{formError}</AlertDescription>
        </Alert>
      )}
      <FormField id={`${id}-reason`} label={label} error={errors.reason} description={description ?? "Kept in the audit log."}>
        <Textarea id={`${id}-reason`} rows={2} maxLength={500} aria-invalid={!!errors.reason} {...form.register("reason")} />
      </FormField>
      <Button type="submit" variant={variant} disabled={pending} aria-busy={pending} className="self-start">
        {pending ? "Saving…" : submitLabel}
      </Button>
    </form>
  );
}
