"use client";

import { useId } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { useActionForm } from "@/components/shared/use-action-form";
import { useConfirm } from "@/components/shared/confirm-dialog";
import { suspendUserAction } from "../actions";
import { SUSPENSION_DURATIONS, SUSPENSION_DURATION_LABELS, suspendFormSchema } from "../schemas";

/**
 * Suspend an account for a set time or until reinstated. While suspended the
 * person cannot sign in, book, message or appear in search, and other people
 * see "Suspended account" next to their name. The reason stays admin-only.
 */
export function SuspendForm({ userId, name }: { userId: string; name: string }) {
  const id = useId();
  const ask = useConfirm();
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: suspendFormSchema,
    defaultValues: { reason: "", duration: "7d", until: "" },
    action: suspendUserAction.bind(null, userId),
    success: "Account suspended.",
    resetOnSuccess: true,
  });
  const duration = form.watch("duration");

  return (
    <form
      noValidate
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const length = duration === "custom" ? "until the chosen date" : SUSPENSION_DURATION_LABELS[duration ?? "7d"].toLowerCase();
        const ok = await ask({
          title: `Suspend ${name}?`,
          description: `For ${length}. They are signed out, cannot sign in, book or message, and others see "Suspended account".`,
          confirmLabel: "Suspend account",
          destructive: true,
        });
        if (ok) void onSubmit();
      }}
    >
      {formError && !errors.reason && !errors.until && (
        <Alert variant="destructive">
          <AlertDescription role="alert">{formError}</AlertDescription>
        </Alert>
      )}
      <div className="flex flex-wrap gap-3">
        <FormField id={`${id}-duration`} label="How long" error={errors.duration}>
          <NativeSelect id={`${id}-duration`} {...form.register("duration")}>
            {SUSPENSION_DURATIONS.map((d) => (
              <NativeSelectOption key={d} value={d}>
                {SUSPENSION_DURATION_LABELS[d]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </FormField>
        {duration === "custom" && (
          <FormField id={`${id}-until`} label="Ends (Pakistan time)" error={errors.until}>
            <Input id={`${id}-until`} type="datetime-local" aria-invalid={!!errors.until} {...form.register("until")} />
          </FormField>
        )}
      </div>
      <FormField id={`${id}-reason`} label="Reason" error={errors.reason} description="Kept in the audit log. Not shown to other users.">
        <Textarea id={`${id}-reason`} rows={2} maxLength={500} aria-invalid={!!errors.reason} {...form.register("reason")} />
      </FormField>
      <Button type="submit" variant="destructive" disabled={pending} aria-busy={pending} className="self-start">
        {pending ? "Saving…" : "Suspend account"}
      </Button>
    </form>
  );
}
