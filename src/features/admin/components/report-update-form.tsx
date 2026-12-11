"use client";

import { useId } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { useActionForm } from "@/components/shared/use-action-form";
import { REPORT_STATUS_LABELS, type ReportStatus } from "@/features/reports/schemas";
import { updateReportAction } from "../actions";
import { REPORT_STATUSES, reportUpdateSchema } from "../schemas";

export function ReportUpdateForm({ reportId, current }: { reportId: string; current: ReportStatus }) {
  const id = useId();
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: reportUpdateSchema,
    defaultValues: { reportId, status: current === "open" ? "in_review" : current, note: "" },
    action: ({ status, note }) => updateReportAction(reportId, { status, note }),
    success: "Report updated.",
    resetOnSuccess: false,
  });
  return (
    <form noValidate onSubmit={onSubmit} className="flex flex-col gap-3">
      {formError && (
        <Alert variant="destructive">
          <AlertDescription role="alert">{formError}</AlertDescription>
        </Alert>
      )}
      <FormField id={`${id}-status`} label="Status" error={errors.status}>
        <NativeSelect id={`${id}-status`} className="w-full sm:w-64" {...form.register("status")}>
          {REPORT_STATUSES.map((s) => (
            <NativeSelectOption key={s} value={s}>
              {REPORT_STATUS_LABELS[s]}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      </FormField>
      <FormField
        id={`${id}-note`}
        label="Outcome note"
        error={errors.note}
        description="Required to resolve or close. Kept with the report and in the audit log."
      >
        <Textarea id={`${id}-note`} rows={3} maxLength={1000} aria-invalid={!!errors.note} {...form.register("note")} />
      </FormField>
      <Button type="submit" disabled={pending} className="self-start">
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
