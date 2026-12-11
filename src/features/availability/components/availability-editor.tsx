"use client";

import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FieldGroup } from "@/components/ui/field";
import { ActionButton } from "@/components/shared/action-button";
import { EmptyState } from "@/components/shared/dashboard-shell";
import { FormError, FormField } from "@/components/shared/form-field";
import { useActionForm } from "@/components/shared/use-action-form";
import { formatKarachi } from "@/lib/i18n/format";
import { WEEKDAYS, formatTime } from "@/lib/time";
import { addAvailabilityAction, addTimeOffAction, deleteAvailabilityAction, deleteTimeOffAction } from "../actions";
import { availabilitySlotSchema, timeOffSchema } from "../schemas";
import type { AvailabilitySlot, TimeOff } from "../queries";

/** Weekly hours grouped by day, Monday first, with remove buttons. */
export function WeeklyHours({ slots, editable = true }: { slots: readonly AvailabilitySlot[]; editable?: boolean }) {
  const order = [1, 2, 3, 4, 5, 6, 0];
  return (
    <dl className="divide-y rounded-xl border">
      {order.map((d) => {
        const day = slots.filter((s) => s.weekday === d);
        return (
          <div key={d} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center">
            <dt className="w-28 shrink-0 font-medium">{WEEKDAYS[d]}</dt>
            <dd className="flex flex-1 flex-wrap items-center gap-2">
              {day.length === 0 && <span className="text-sm text-muted-foreground">Not working</span>}
              {day.map((s) => (
                <span key={s.id} className="inline-flex items-center gap-1 rounded-lg bg-muted px-2 py-1 text-sm">
                  {formatTime(s.startTime)} – {formatTime(s.endTime)}
                  {editable && (
                    <ActionButton
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2"
                      action={deleteAvailabilityAction.bind(null, s.id)}
                      success="Removed."
                    >
                      <span aria-hidden>×</span>
                      <span className="sr-only">
                        Remove {WEEKDAYS[d]} {formatTime(s.startTime)} to {formatTime(s.endTime)}
                      </span>
                    </ActionButton>
                  )}
                </span>
              ))}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function AddHoursForm() {
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: availabilitySlotSchema,
    defaultValues: { weekdays: [], startTime: "09:00", endTime: "17:00" },
    action: addAvailabilityAction,
    success: "Working hours added.",
    resetOnSuccess: true,
  });
  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <FormError message={formError} />
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Days</legend>
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <label key={d} className="flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm has-checked:border-primary has-checked:bg-primary/10">
                <input type="checkbox" value={d} className="size-4 accent-primary" {...form.register("weekdays")} />
                {WEEKDAYS[d]}
              </label>
            ))}
          </div>
          {errors.weekdays && (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {errors.weekdays.message}
            </p>
          )}
        </fieldset>
        <div className="grid max-w-md gap-4 grid-cols-2">
          <FormField id="startTime" label="From" error={errors.startTime}>
            <Input id="startTime" type="time" step={900} {...form.register("startTime")} />
          </FormField>
          <FormField id="endTime" label="Until" error={errors.endTime}>
            <Input id="endTime" type="time" step={900} {...form.register("endTime")} />
          </FormField>
        </div>
        <p className="text-sm text-muted-foreground">Pakistan time. Customers can only request visits inside these hours.</p>
        <Button type="submit" disabled={pending} className="w-fit">
          {pending ? "Adding…" : "Add hours"}
        </Button>
      </FieldGroup>
    </form>
  );
}

export function TimeOffList({ items }: { items: readonly TimeOff[] }) {
  if (!items.length) return <EmptyState title="No upcoming time off" />;
  return (
    <ul className="flex flex-col gap-2">
      {items.map((t) => (
        <li key={t.id} className="flex flex-col gap-2 rounded-xl border p-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-medium">
              {formatKarachi(t.startsAt)} – {formatKarachi(t.endsAt)}
            </p>
            {t.reason && <p className="text-sm text-muted-foreground">{t.reason}</p>}
          </div>
          <ActionButton variant="outline" size="sm" action={deleteTimeOffAction.bind(null, t.id)} confirm="Remove this time off?" success="Removed.">
            Remove
          </ActionButton>
        </li>
      ))}
    </ul>
  );
}

export function AddTimeOffForm() {
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: timeOffSchema,
    defaultValues: { startsAt: "", endsAt: "", reason: "" },
    action: addTimeOffAction,
    resetOnSuccess: true,
    onSuccess: (data) => {
      toast.success("Time off added. New requests during it are blocked.");
      if (data?.affected) {
        toast.warning(
          `You have ${data.affected} confirmed booking${data.affected > 1 ? "s" : ""} during this time. Please reschedule or cancel ${data.affected > 1 ? "them" : "it"} from Bookings.`,
        );
      }
    },
  });
  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <FormError message={formError} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="off-start" label="From" error={errors.startsAt}>
            <Input id="off-start" type="datetime-local" {...form.register("startsAt")} />
          </FormField>
          <FormField id="off-end" label="Until" error={errors.endsAt}>
            <Input id="off-end" type="datetime-local" {...form.register("endsAt")} />
          </FormField>
        </div>
        <FormField id="off-reason" label="Note for yourself (optional)" error={errors.reason}>
          <Textarea id="off-reason" rows={2} maxLength={200} {...form.register("reason")} />
        </FormField>
        <Button type="submit" disabled={pending} className="w-fit">
          {pending ? "Adding…" : "Add time off"}
        </Button>
      </FieldGroup>
    </form>
  );
}
