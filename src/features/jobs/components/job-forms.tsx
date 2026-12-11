"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useWatch } from "react-hook-form";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { FieldGroup } from "@/components/ui/field";
import { ActionButton } from "@/components/shared/action-button";
import { CheckboxRow, FormError, FormField } from "@/components/shared/form-field";
import { UserAvatar } from "@/components/shared/user-avatar";
import { useActionForm } from "@/components/shared/use-action-form";
import { formatKarachi, formatPKR } from "@/lib/i18n/format";
import { WEEKDAYS, addDays, karachiToday } from "@/lib/time";
import { ENGAGEMENT_LABELS } from "@/features/services/labels";
import { VerificationBadges, Stars } from "@/features/marketplace/components/verification-badges";
import { applyToJobAction, makeOfferAction, saveJobPostAction, setApplicationStatusAction } from "../actions";
import { APPLICATION_STATUS_LABELS, JOB_ENGAGEMENTS, jobPostSchema } from "../schemas";
import type { Applicant, MyJobPost } from "../queries";

type Option = { id: number; name: string };

export function JobPostForm({ categories, cities, post }: { categories: readonly Option[]; cities: readonly Option[]; post?: MyJobPost }) {
  const router = useRouter();
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: jobPostSchema,
    defaultValues: post
      ? {
          id: post.id,
          title: post.title,
          categoryIds: post.categoryIds.map(String),
          engagementType: post.engagementType as (typeof JOB_ENGAGEMENTS)[number],
          monthlySalary: post.monthlySalaryPkr,
          cityId: post.cityId,
          areaName: post.areaName,
          workingDays: post.workingDays.map(String),
          weeklyHoliday: post.weeklyHoliday?.toString() ?? "",
          dailyStartTime: post.dailyStartTime?.slice(0, 5) ?? "",
          dailyEndTime: post.dailyEndTime?.slice(0, 5) ?? "",
          accommodation: post.accommodationProvided,
          roomDetails: post.roomDetails ?? "",
          meals: post.mealsProvided,
          foodDetails: post.foodDetails ?? "",
          startDate: post.startDate,
          durationMonths: post.durationMonths?.toString() ?? "",
          responsibilities: post.responsibilities,
        }
      : {
          title: "",
          categoryIds: [],
          engagementType: "live_in",
          monthlySalary: "",
          cityId: "",
          areaName: "",
          workingDays: ["1", "2", "3", "4", "5", "6"],
          weeklyHoliday: "0",
          dailyStartTime: "",
          dailyEndTime: "",
          accommodation: true,
          roomDetails: "",
          meals: true,
          foodDetails: "",
          startDate: addDays(karachiToday(), 14),
          durationMonths: "",
          responsibilities: "",
        },
    action: saveJobPostAction,
    success: post ? "Job post updated." : "Job posted. House helpers can now apply.",
    onSuccess: (data) => router.push(`/customer/jobs/${data?.id ?? post?.id ?? ""}`),
    refresh: false,
  });
  const type = useWatch({ control: form.control, name: "engagementType" });
  const accommodation = useWatch({ control: form.control, name: "accommodation" });
  const meals = useWatch({ control: form.control, name: "meals" });

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <FormError message={formError} />
        <FormField id="job-title" label="Job title" error={errors.title}>
          <Input id="job-title" placeholder="e.g. Live-in cook and housekeeper" {...form.register("title")} />
        </FormField>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Services needed</legend>
          <div className="flex flex-wrap gap-2">
            {categories.map((c) => (
              <label key={c.id} className="flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm has-checked:border-primary has-checked:bg-primary/10">
                <input type="checkbox" value={c.id} className="size-4 accent-primary" {...form.register("categoryIds")} />
                {c.name}
              </label>
            ))}
          </div>
          {errors.categoryIds && <p role="alert" className="mt-2 text-sm text-destructive">{errors.categoryIds.message}</p>}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField id="job-type" label="Type" error={errors.engagementType}>
            <NativeSelect id="job-type" className="w-full" {...form.register("engagementType")}>
              {JOB_ENGAGEMENTS.map((e) => (
                <NativeSelectOption key={e} value={e}>
                  {ENGAGEMENT_LABELS[e]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="job-salary" label="Monthly salary (PKR)" error={errors.monthlySalary}>
            <Input id="job-salary" type="number" inputMode="numeric" min={1000} {...form.register("monthlySalary")} />
          </FormField>
          <FormField id="job-start" label="Start date" error={errors.startDate}>
            <Input id="job-start" type="date" min={addDays(karachiToday(), 1)} {...form.register("startDate")} />
          </FormField>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField id="job-city" label="City" error={errors.cityId}>
            <NativeSelect id="job-city" className="w-full" {...form.register("cityId")}>
              <NativeSelectOption value="">Choose…</NativeSelectOption>
              {cities.map((c) => (
                <NativeSelectOption key={c.id} value={c.id}>
                  {c.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="job-area" label="Town or area" error={errors.areaName} description="Shown to applicants. Your address is shared only after an offer is accepted.">
            <Input id="job-area" {...form.register("areaName")} />
          </FormField>
          <FormField id="job-duration" label="Duration (months, optional)" error={errors.durationMonths}>
            <Input id="job-duration" type="number" min={1} max={60} {...form.register("durationMonths")} />
          </FormField>
        </div>
        <fieldset>
          <legend className="mb-2 text-sm font-medium">Working days</legend>
          <div className="flex flex-wrap gap-2">
            {[1, 2, 3, 4, 5, 6, 0].map((d) => (
              <label key={d} className="flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm has-checked:border-primary has-checked:bg-primary/10">
                <input type="checkbox" value={d} className="size-4 accent-primary" {...form.register("workingDays")} />
                {WEEKDAYS[d]}
              </label>
            ))}
          </div>
          {errors.workingDays && <p role="alert" className="mt-2 text-sm text-destructive">{errors.workingDays.message}</p>}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField id="job-holiday" label="Weekly holiday" error={errors.weeklyHoliday}>
            <NativeSelect id="job-holiday" className="w-full" {...form.register("weeklyHoliday")}>
              <NativeSelectOption value="">None</NativeSelectOption>
              {[0, 1, 2, 3, 4, 5, 6].map((d) => (
                <NativeSelectOption key={d} value={d}>
                  {WEEKDAYS[d]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id="job-from" label={type === "live_in" ? "Daily start (optional)" : "Daily start"} error={errors.dailyStartTime}>
            <Input id="job-from" type="time" step={900} {...form.register("dailyStartTime")} />
          </FormField>
          <FormField id="job-to" label={type === "live_in" ? "Daily end (optional)" : "Daily end"} error={errors.dailyEndTime}>
            <Input id="job-to" type="time" step={900} {...form.register("dailyEndTime")} />
          </FormField>
        </div>
        <CheckboxRow id="job-accommodation" label="Accommodation provided" description={type === "live_in" ? "Required for live-in jobs." : undefined} {...form.register("accommodation")} />
        {errors.accommodation && <p role="alert" className="text-sm text-destructive">{errors.accommodation.message}</p>}
        {accommodation && (
          <FormField id="job-room" label="Room details" error={errors.roomDetails}>
            <Input id="job-room" maxLength={300} placeholder="e.g. separate room with fan and attached bathroom" {...form.register("roomDetails")} />
          </FormField>
        )}
        <CheckboxRow id="job-meals" label="Food provided" {...form.register("meals")} />
        {meals && (
          <FormField id="job-food" label="Food details" error={errors.foodDetails}>
            <Input id="job-food" maxLength={300} placeholder="e.g. three meals a day" {...form.register("foodDetails")} />
          </FormField>
        )}
        <FormField id="job-resp" label="Responsibilities" error={errors.responsibilities}>
          <Textarea id="job-resp" rows={5} maxLength={2000} {...form.register("responsibilities")} />
        </FormField>
        <Button type="submit" disabled={pending} className="w-fit">
          {pending ? "Saving…" : post ? "Save changes" : "Post job"}
        </Button>
      </FieldGroup>
    </form>
  );
}

export function ApplyForm({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [coverNote, setCoverNote] = useState("");
  const [expectedSalary, setExpectedSalary] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await applyToJobAction({ jobId, coverNote, expectedSalary });
          if (!r.ok) return setError(Object.values(r.fieldErrors ?? {}).flat()[0] ?? r.error);
          toast.success("Application sent.");
          router.refresh();
        });
      }}
    >
      <FormError message={error} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`cover-${jobId}`} className="text-sm font-medium">
          Short note to the family (optional)
        </label>
        <Textarea id={`cover-${jobId}`} rows={2} maxLength={1000} value={coverNote} onChange={(e) => setCoverNote(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`salary-${jobId}`} className="text-sm font-medium">
          Expected monthly salary (optional)
        </label>
        <Input id={`salary-${jobId}`} type="number" min={1000} className="max-w-48" value={expectedSalary} onChange={(e) => setExpectedSalary(e.target.value)} />
      </div>
      <Button type="submit" disabled={pending} className="w-fit">
        {pending ? "Sending…" : "Apply"}
      </Button>
    </form>
  );
}

function OfferForm({ applicationId, addresses, salary }: { applicationId: string; addresses: { id: string; label: string }[]; salary: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [addressId, setAddressId] = useState(addresses[0]?.id ?? "");
  const [monthlySalary, setMonthlySalary] = useState(String(salary));
  const [startDate, setStartDate] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (!addresses.length) return <p className="text-sm text-muted-foreground">Add a work address on your profile page before making an offer.</p>;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        setError(null);
        start(async () => {
          const r = await makeOfferAction({ applicationId, addressId, monthlySalary, startDate, note });
          if (!r.ok) return setError(Object.values(r.fieldErrors ?? {}).flat()[0] ?? r.error);
          toast.success("Offer sent. The worker has 7 days to accept.");
          router.refresh();
        });
      }}
    >
      <FormError message={error} />
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`o-addr-${applicationId}`} className="text-sm font-medium">
            Work address
          </label>
          <NativeSelect id={`o-addr-${applicationId}`} className="w-full" value={addressId} onChange={(e) => setAddressId(e.target.value)}>
            {addresses.map((a) => (
              <NativeSelectOption key={a.id} value={a.id}>
                {a.label}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`o-sal-${applicationId}`} className="text-sm font-medium">
            Monthly salary (PKR)
          </label>
          <Input id={`o-sal-${applicationId}`} type="number" min={1000} value={monthlySalary} onChange={(e) => setMonthlySalary(e.target.value)} />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`o-start-${applicationId}`} className="text-sm font-medium">
            Start date (optional)
          </label>
          <Input id={`o-start-${applicationId}`} type="date" min={addDays(karachiToday(), 1)} value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`o-note-${applicationId}`} className="text-sm font-medium">
          Message (optional)
        </label>
        <Textarea id={`o-note-${applicationId}`} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <p className="text-sm text-muted-foreground">
        The offer uses the terms of this job post. If accepted, it becomes your employment agreement and the worker sees the work address.
      </p>
      <Button type="submit" disabled={pending} className="w-fit">
        {pending ? "Sending…" : "Send offer"}
      </Button>
    </form>
  );
}

export function ApplicantList({
  applicants,
  open,
  addresses,
  salary,
}: {
  applicants: readonly Applicant[];
  open: boolean;
  addresses: { id: string; label: string }[];
  salary: number;
}) {
  if (!applicants.length) return <p className="text-sm text-muted-foreground">No applications yet.</p>;
  return (
    <ul className="flex flex-col gap-3">
      {applicants.map((a) => (
        <li key={a.id} className="flex flex-col gap-3 rounded-2xl border bg-card p-5 shadow-sm">
          <div className="flex flex-wrap items-start gap-3">
            <UserAvatar name={a.name} url={a.avatarUrl} />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <p className="font-medium">{a.name}</p>
              <p className="text-sm text-muted-foreground">
                {a.headline || "House helper"} · {a.yearsExperience} yrs experience
              </p>
              <Stars avg={a.ratingAvg} count={a.ratingCount} />
              <VerificationBadges identityVerified={a.identityVerified} policeVerified={a.policeVerified} qualified={false} />
            </div>
            <Badge variant={a.status === "hired" ? "default" : "secondary"}>{APPLICATION_STATUS_LABELS[a.status]}</Badge>
          </div>
          {a.coverNote && <p className="text-sm">“{a.coverNote}”</p>}
          <p className="text-sm text-muted-foreground">
            Applied {formatKarachi(a.appliedAt, "d MMM yyyy")}
            {a.expectedSalaryPkr ? ` · expects ${formatPKR(a.expectedSalaryPkr)} / month` : ""}
          </p>
          {a.bookingId && (
            <a href={`/customer/bookings/${a.bookingId}`} className="text-sm text-primary underline-offset-4 hover:underline">
              {a.status === "hired" ? "View employment agreement" : "View offer"}
            </a>
          )}
          {open && (a.status === "applied" || a.status === "shortlisted") && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-2">
                {a.status === "applied" && (
                  <ActionButton size="sm" variant="outline" action={setApplicationStatusAction.bind(null, a.id, "shortlisted")} success="Shortlisted.">
                    Shortlist
                  </ActionButton>
                )}
                <ActionButton
                  size="sm"
                  variant="ghost"
                  action={setApplicationStatusAction.bind(null, a.id, "not_selected")}
                  confirm={`Mark ${a.name} as not selected?`}
                  success="Updated."
                >
                  Not selected
                </ActionButton>
              </div>
              <details className="rounded-lg border p-3">
                <summary className="cursor-pointer text-sm font-medium">Make an offer</summary>
                <div className="mt-3">
                  <OfferForm applicationId={a.id} addresses={addresses} salary={a.expectedSalaryPkr ?? salary} />
                </div>
              </details>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
