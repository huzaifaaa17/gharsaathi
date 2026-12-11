"use client";

import { useId } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { useActionForm } from "@/components/shared/use-action-form";
import { PAYMENT_STATUS_LABELS, type PaymentStatus } from "@/features/bookings/status";
import { setPaymentStatusAction } from "../actions";
import { PAYMENT_STATUSES, paymentStatusSchema } from "../schemas";

export function PaymentStatusForm({ bookingId, current }: { bookingId: string; current: PaymentStatus }) {
  const id = useId();
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: paymentStatusSchema,
    defaultValues: { bookingId, status: current, reason: "" },
    action: ({ status, reason }) => setPaymentStatusAction(bookingId, { status, reason }),
    success: "Payment status updated.",
  });
  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-3">
      {formError && (
        <Alert variant="destructive">
          <AlertDescription role="alert">{formError}</AlertDescription>
        </Alert>
      )}
      <FormField id={`${id}-status`} label="Payment status" error={errors.status}>
        <NativeSelect id={`${id}-status`} className="w-full sm:w-64" {...form.register("status")}>
          {PAYMENT_STATUSES.map((s) => (
            <NativeSelectOption key={s} value={s}>
              {PAYMENT_STATUS_LABELS[s]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </FormField>
      <FormField id={`${id}-reason`} label="Reason" error={errors.reason} description="Kept in the audit log.">
        <Textarea id={`${id}-reason`} rows={2} maxLength={500} aria-invalid={!!errors.reason} {...form.register("reason")} />
      </FormField>
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? "Saving…" : "Update payment status"}
      </Button>
    </form>
  );
}
