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
import { useState } from "react";
import { formatKarachi } from "@/lib/i18n/format";
import { WEEKDAYS, formatTime } from "@/lib/time";
import {
  addAvailabilityAction,
  addDaysOffAction,
  addTimeOffAction,
  clearWeeklyHoursAction,
  deleteAvailabilityAction,
  deleteTimeOffAction,
  setWeeklyDayOffAction,
} from "../actions";
import { availabilitySlotSchema, daysOffSchema, timeOffSchema, wholeDaysOf } from "../schemas";
import type { AvailabilitySlot, TimeOff } from "../queries";

/** Weekly hours grouped by day, Monday first, with remove and "day off" buttons. */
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
              {day.length === 0 && <span className="text-sm text-muted-foreground">Day off</span>}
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
              {editable && day.length > 0 && (
                <ActionButton
                  variant="outline"
                  size="sm"
                  className="ms-auto"
                  action={setWeeklyDayOffAction.bind(null, d)}
                  confirm={`Make every ${WEEKDAYS[d]} a day off? This removes your ${WEEKDAYS[d]} hours.`}
                  success={`${WEEKDAYS[d]} is now a day off.`}
                >
                  Day off
                </ActionButton>
              )}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** Removes every weekly window so the provider can set the schedule again. */
export function ClearWeeklyHoursButton({ disabled }: { disabled?: boolean }) {
  if (disabled) return null;
  return (
    <ActionButton
      variant="ghost"
      size="sm"
      className="w-fit"
      action={clearWeeklyHoursAction}
      confirm="Remove all your weekly hours? Customers cannot request visits until you add hours again."
      success="All weekly hours removed."
    >
      Clear all hours
    </ActionButton>
  );
}

const HOURS_DEFAULTS = { weekdays: [] as string[], startTime: "09:00", endTime: "17:00" };

export function AddHoursForm() {
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: availabilitySlotSchema,
    defaultValues: HOURS_DEFAULTS,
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
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Adding…" : "Add hours"}
          </Button>
          <Button type="button" variant="outline" disabled={pending} onClick={() => form.reset(HOURS_DEFAULTS)}>
            Reset
          </Button>
        </div>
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
            <p className="font-medium">{describeTimeOff(t)}</p>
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

function describeTimeOff(t: TimeOff): string {
  const days = wholeDaysOf(t.startsAt, t.endsAt);
  if (!days) return `${formatKarachi(t.startsAt)} – ${formatKarachi(t.endsAt)}`;
  const label = (d: string) => formatKarachi(`${d}T12:00:00+05:00`, "EEE d MMM yyyy");
  return days.first === days.last ? `${label(days.first)} (whole day)` : `${label(days.first)} – ${label(days.last)} (whole days)`;
}

/** Time off as whole days (default) or as specific hours. */
export function TimeOffForms() {
  const [mode, setMode] = useState<"days" | "hours">("days");
  return (
    <div className="flex flex-col gap-4">
      <div role="radiogroup" aria-label="Type of time off" className="inline-flex w-fit rounded-lg border p-1">
        {(
          [
            ["days", "Whole days"],
            ["hours", "Specific hours"],
          ] as const
        ).map(([value, label]) => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={mode === value}
            onClick={() => setMode(value)}
            className="min-h-9 rounded-md px-3 text-sm font-medium aria-checked:bg-primary aria-checked:text-primary-foreground"
          >
            {label}
          </button>
        ))}
      </div>
      {mode === "days" ? <AddDaysOffForm /> : <AddTimeOffForm />}
    </div>
  );
}

function warnAboutBookings(affected: number | undefined) {
  if (affected) {
    toast.warning(
      `You have ${affected} confirmed booking${affected > 1 ? "s" : ""} during this time. Please reschedule or cancel ${affected > 1 ? "them" : "it"} from Bookings.`,
    );
  }
}

const DAYS_OFF_DEFAULTS = { startDate: "", endDate: "", reason: "" };

export function AddDaysOffForm() {
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: daysOffSchema,
    defaultValues: DAYS_OFF_DEFAULTS,
    action: addDaysOffAction,
    resetOnSuccess: true,
    onSuccess: (data) => {
      toast.success("Days off added. New requests on those days are blocked.");
      warnAboutBookings(data?.affected);
    },
  });
  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <FormError message={formError} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="days-off-start" label="First day off" error={errors.startDate}>
            <Input id="days-off-start" type="date" {...form.register("startDate")} />
          </FormField>
          <FormField id="days-off-end" label="Last day off" error={errors.endDate}>
            <Input id="days-off-end" type="date" {...form.register("endDate")} />
          </FormField>
        </div>
        <p className="text-sm text-muted-foreground">The whole day is blocked, from midnight to midnight (Pakistan time). For one day, pick the same date twice.</p>
        <FormField id="days-off-reason" label="Note for yourself (optional)" error={errors.reason}>
          <Textarea id="days-off-reason" rows={2} maxLength={200} {...form.register("reason")} />
        </FormField>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Adding…" : "Add days off"}
          </Button>
          <Button type="button" variant="outline" disabled={pending} onClick={() => form.reset(DAYS_OFF_DEFAULTS)}>
            Reset
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}

const TIME_OFF_DEFAULTS = { startsAt: "", endsAt: "", reason: "" };

export function AddTimeOffForm() {
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: timeOffSchema,
    defaultValues: TIME_OFF_DEFAULTS,
    action: addTimeOffAction,
    resetOnSuccess: true,
    onSuccess: (data) => {
      toast.success("Time off added. New requests during it are blocked.");
      warnAboutBookings(data?.affected);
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
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Adding…" : "Add time off"}
          </Button>
          <Button type="button" variant="outline" disabled={pending} onClick={() => form.reset(TIME_OFF_DEFAULTS)}>
            Reset
          </Button>
        </div>
      </FieldGroup>
    </form>
  );
}
