"use client";

import { useId } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { useActionForm } from "@/components/shared/use-action-form";
import { useConfirm } from "@/components/shared/confirm-dialog";
import { adminDeleteAccountAction } from "../actions";
import { adminDeleteSchema } from "../schemas";

/**
 * Permanently delete another person's account. The admin types the account
 * name, gives a reason and confirms once more. The database does the rest
 * (see admin_delete_account) and cannot be undone.
 */
export function AdminDeleteForm({ userId, name }: { userId: string; name: string }) {
  const id = useId();
  const ask = useConfirm();
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: adminDeleteSchema,
    defaultValues: { confirmName: "", reason: "" },
    action: adminDeleteAccountAction.bind(null, userId),
    success: "Account deleted.",
  });

  return (
    <form
      noValidate
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await ask({
          title: `Delete ${name}'s account permanently?`,
          description: "This cannot be undone. Their open bookings and jobs are cancelled and the other people are notified.",
          confirmLabel: "Delete account",
          destructive: true,
        });
        if (ok) void onSubmit();
      }}
    >
      {formError && !errors.confirmName && !errors.reason && (
        <Alert variant="destructive">
          <AlertDescription role="alert">{formError}</AlertDescription>
        </Alert>
      )}
      <FormField id={`${id}-name`} label={`Type "${name}" to confirm`} error={errors.confirmName}>
        <Input id={`${id}-name`} autoComplete="off" aria-invalid={!!errors.confirmName} {...form.register("confirmName")} />
      </FormField>
      <FormField id={`${id}-reason`} label="Reason" error={errors.reason} description="Kept in the audit log.">
        <Textarea id={`${id}-reason`} rows={2} maxLength={500} aria-invalid={!!errors.reason} {...form.register("reason")} />
      </FormField>
      <Button type="submit" variant="destructive" disabled={pending} aria-busy={pending} className="self-start">
        {pending ? "Deleting…" : "Delete account"}
      </Button>
    </form>
  );
}
