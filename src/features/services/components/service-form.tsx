"use client";

import { useEffect, useMemo } from "react";
import { useWatch } from "react-hook-form";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { FieldGroup } from "@/components/ui/field";
import { FormError, FormField } from "@/components/shared/form-field";
import { useActionForm } from "@/components/shared/use-action-form";
import { saveServiceAction } from "../actions";
import { ENGAGEMENT_LABELS, PRICING_NAMES, type EngagementType, type PricingUnit } from "../labels";
import { needsSessionLength, serviceSchema } from "../schemas";
import type { MyService, ServiceCategory } from "../queries";

type Props = {
  categories: readonly ServiceCategory[];
  /** Editing an existing service; omit to add a new one. */
  service?: MyService;
  onDone?: () => void;
};

export function ServiceForm({ categories, service, onDone }: Props) {
  const first = categories[0];
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: serviceSchema,
    defaultValues: service
      ? {
          id: service.id,
          categoryId: service.categoryId,
          title: service.title,
          description: service.description ?? "",
          engagementType: service.engagementType,
          pricingUnit: service.pricingUnit,
          pricePkr: service.pricePkr,
          sessionMinutes: service.sessionMinutes ?? "",
          packageSessions: service.packageSessions ?? "",
        }
      : {
          categoryId: first?.id ?? "",
          title: "",
          description: "",
          engagementType: first?.allowedEngagements[0] ?? "one_time",
          pricingUnit: first?.allowedPricing[0] ?? "hourly",
          pricePkr: "",
          sessionMinutes: "",
          packageSessions: "",
        },
    action: saveServiceAction,
    success: service ? "Service updated." : "Service added.",
    resetOnSuccess: !service,
    onSuccess: () => onDone?.(),
  });

  const categoryId = Number(useWatch({ control: form.control, name: "categoryId" }));
  const engagement = useWatch({ control: form.control, name: "engagementType" }) as EngagementType;
  const unit = useWatch({ control: form.control, name: "pricingUnit" }) as PricingUnit;
  const category = categories.find((c) => c.id === categoryId);
  const engagements = useMemo(() => category?.allowedEngagements ?? [], [category]);
  const units = useMemo(
    () => (category?.allowedPricing ?? []).filter((u) => (engagement === "one_time" ? u !== "monthly" : u === "monthly")),
    [category, engagement],
  );

  // Keep the dependent selects valid when the service type changes.
  useEffect(() => {
    if (engagements.length && !engagements.includes(engagement)) form.setValue("engagementType", engagements[0]!);
  }, [engagements, engagement, form]);
  useEffect(() => {
    if (units.length && !units.includes(unit)) form.setValue("pricingUnit", units[0]!);
  }, [units, unit, form]);

  const idp = service ? `svc-${service.id.slice(0, 8)}-` : "svc-new-";

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <FormError message={formError} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id={`${idp}category`} label="Service type" error={errors.categoryId}>
            <NativeSelect id={`${idp}category`} className="w-full" {...form.register("categoryId")}>
              {categories.map((c) => (
                <NativeSelectOption key={c.id} value={c.id}>
                  {c.name}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id={`${idp}title`} label="Name customers see" error={errors.title}>
            <Input id={`${idp}title`} placeholder="e.g. Home cooking, Post-surgery rehab" {...form.register("title")} />
          </FormField>
        </div>
        <FormField id={`${idp}description`} label="Description (optional)" error={errors.description}>
          <Textarea id={`${idp}description`} rows={3} maxLength={1000} {...form.register("description")} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField id={`${idp}engagement`} label="Arrangement" error={errors.engagementType}>
            <NativeSelect id={`${idp}engagement`} className="w-full" {...form.register("engagementType")}>
              {engagements.map((e) => (
                <NativeSelectOption key={e} value={e}>
                  {ENGAGEMENT_LABELS[e]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id={`${idp}unit`} label="Price type" error={errors.pricingUnit}>
            <NativeSelect id={`${idp}unit`} className="w-full" {...form.register("pricingUnit")}>
              {units.map((u) => (
                <NativeSelectOption key={u} value={u}>
                  {PRICING_NAMES[u]}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
          <FormField id={`${idp}price`} label={unit === "package" ? "Package price (PKR)" : "Price (PKR)"} error={errors.pricePkr}>
            <Input id={`${idp}price`} type="number" inputMode="numeric" min={1} {...form.register("pricePkr")} />
          </FormField>
        </div>
        {(needsSessionLength(unit) || unit === "package") && (
          <div className="grid gap-4 sm:grid-cols-3">
            {needsSessionLength(unit) && (
              <FormField id={`${idp}minutes`} label={unit === "fixed" ? "Visit length (minutes)" : "Session length (minutes)"} error={errors.sessionMinutes}>
                <Input id={`${idp}minutes`} type="number" inputMode="numeric" min={15} max={720} step={5} {...form.register("sessionMinutes")} />
              </FormField>
            )}
            {unit === "package" && (
              <FormField id={`${idp}sessions`} label="Sessions in the package" error={errors.packageSessions} description="Customers choose all session times when they book.">
                <Input id={`${idp}sessions`} type="number" inputMode="numeric" min={2} max={50} {...form.register("packageSessions")} />
              </FormField>
            )}
          </div>
        )}
        {category?.isHealthcare && (
          <p className="text-sm text-muted-foreground">
            {category.name} can only be offered after your required qualifications
            {category.requiredCredentials.length > 1 ? " and registration are" : " is"} approved by GharSaathi staff.
          </p>
        )}
        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? "Saving…" : service ? "Save changes" : "Add service"}
          </Button>
          {onDone && (
            <Button type="button" variant="ghost" onClick={onDone}>
              Cancel
            </Button>
          )}
        </div>
      </FieldGroup>
    </form>
  );
}
