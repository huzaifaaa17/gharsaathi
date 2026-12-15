"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FieldGroup } from "@/components/ui/field";
import { FormError, FormField } from "@/components/shared/form-field";
import { useActionForm } from "@/components/shared/use-action-form";
import { useConfirm } from "@/components/shared/confirm-dialog";
import { deleteAccountAction } from "../actions";
import { DELETE_CONFIRMATION, deleteAccountSchema } from "../schemas";

/** Typed confirmation plus a final dialog before the account is deleted. */
export function DeleteAccountForm() {
  const ask = useConfirm();
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: deleteAccountSchema,
    defaultValues: { confirm: "" },
    action: deleteAccountAction,
  });
  return (
    <form
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (!(await form.trigger())) return;
        const ok = await ask({
          title: "Delete your account permanently?",
          description: "This cannot be undone. You will be signed out straight away.",
          confirmLabel: "Yes, delete my account",
          destructive: true,
        });
        if (ok) await onSubmit();
      }}
    >
      <FieldGroup>
        <FormError message={formError} />
        <FormField id="delete-confirm" label={`Type ${DELETE_CONFIRMATION} to confirm`} error={errors.confirm}>
          <Input id="delete-confirm" autoComplete="off" spellCheck={false} className="max-w-xs" {...form.register("confirm")} />
        </FormField>
        <Button type="submit" variant="destructive" disabled={pending} className="w-fit">
          {pending ? "Deleting…" : "Delete my account"}
        </Button>
      </FieldGroup>
    </form>
  );
}
