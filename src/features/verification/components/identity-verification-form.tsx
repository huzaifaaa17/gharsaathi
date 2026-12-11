"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { createClient } from "@/lib/supabase/client";
import type { City } from "@/features/locations/queries";
import { submitIdentityAction } from "../actions";
import { identityDetailsSchema, validateDocumentFile, type DocumentKind, type IdentityDetailsInput } from "../schemas";

const DOC_LABELS: Record<DocumentKind, { label: string; hint: string; accept: string }> = {
  cnicFront: { label: "CNIC — front side", hint: "Clear photo or scan. JPG, PNG, WebP or PDF, up to 5 MB.", accept: "image/jpeg,image/png,image/webp,application/pdf" },
  cnicBack: { label: "CNIC — back side", hint: "Clear photo or scan. JPG, PNG, WebP or PDF, up to 5 MB.", accept: "image/jpeg,image/png,image/webp,application/pdf" },
  photo: { label: "Your photograph", hint: "A recent photo of your face. JPG, PNG or WebP, up to 5 MB.", accept: "image/jpeg,image/png,image/webp" },
};

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

export function IdentityVerificationForm({ userId, cities }: { userId: string; cities: City[] }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [files, setFiles] = useState<Partial<Record<DocumentKind, File>>>({});
  const [fileErrors, setFileErrors] = useState<Partial<Record<DocumentKind, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [stage, setStage] = useState<"idle" | "uploading" | "submitting">("idle");

  const form = useForm<IdentityDetailsInput>({
    resolver: zodResolver(identityDetailsSchema),
    defaultValues: { fullLegalName: "", cnicNumber: "", cityId: 0, areaName: "", addressLine: "", landmark: "", consent: false as unknown as true },
  });
  const err = form.formState.errors;

  const pickFile = (kind: DocumentKind, file: File | undefined) => {
    setFiles((f) => ({ ...f, [kind]: file }));
    setFileErrors((e) => ({ ...e, [kind]: file ? (validateDocumentFile(file, kind) ?? undefined) : "This document is required." }));
  };

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    const nextErrors: Partial<Record<DocumentKind, string>> = {};
    for (const kind of ["cnicFront", "cnicBack", "photo"] as const) {
      const f = files[kind];
      nextErrors[kind] = f ? (validateDocumentFile(f, kind) ?? undefined) : "This document is required.";
    }
    setFileErrors(nextErrors);
    if (Object.values(nextErrors).some(Boolean)) return;

    startTransition(async () => {
      const supabase = createClient();
      const paths: Partial<Record<DocumentKind, string>> = {};

      setStage("uploading");
      for (const kind of ["cnicFront", "cnicBack", "photo"] as const) {
        const file = files[kind]!;
        const path = `${userId}/${crypto.randomUUID()}.${EXT[file.type]}`;
        const { error } = await supabase.storage
          .from("identity-documents")
          .upload(path, file, { contentType: file.type, upsert: false });
        if (error) {
          setStage("idle");
          setFormError("Upload failed. Check your connection and try again.");
          return;
        }
        paths[kind] = path;
      }

      setStage("submitting");
      const result = await submitIdentityAction({
        ...values,
        cnicFrontPath: paths.cnicFront!,
        cnicBackPath: paths.cnicBack!,
        photoPath: paths.photo!,
      });
      setStage("idle");

      if (!result.ok) {
        // Do not leave orphaned documents behind if the submission was refused.
        await supabase.storage.from("identity-documents").remove(Object.values(paths) as string[]);
        setFormError(result.error);
        return;
      }
      toast.success("Submitted. We will review your documents soon.");
      router.refresh();
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <Alert>
          <AlertTitle>Development build</AlertTitle>
          <AlertDescription>
            Use dummy details and sample images only. Never upload a real CNIC to a test system.
          </AlertDescription>
        </Alert>

        {formError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        )}

        <FieldSet>
          <FieldLegend>Your details</FieldLegend>
          <Field data-invalid={!!err.fullLegalName}>
            <FieldLabel htmlFor="fullLegalName">Full name (as on CNIC)</FieldLabel>
            <Input id="fullLegalName" autoComplete="name" aria-invalid={!!err.fullLegalName} {...form.register("fullLegalName")} />
            <FieldError errors={[err.fullLegalName]} />
          </Field>
          <Field data-invalid={!!err.cnicNumber}>
            <FieldLabel htmlFor="cnicNumber">CNIC number</FieldLabel>
            <Input id="cnicNumber" inputMode="numeric" placeholder="12345-1234567-1" dir="ltr" autoComplete="off" aria-invalid={!!err.cnicNumber} {...form.register("cnicNumber")} />
            <FieldDescription>13 digits. Dashes are optional.</FieldDescription>
            <FieldError errors={[err.cnicNumber]} />
          </Field>
        </FieldSet>

        <FieldSet>
          <FieldLegend>Residential address</FieldLegend>
          <FieldDescription>
            Your exact address is private. Providers only see your area until a booking is confirmed.
          </FieldDescription>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field data-invalid={!!err.cityId}>
              <FieldLabel htmlFor="cityId">City</FieldLabel>
              <NativeSelect
                id="cityId"
                aria-invalid={!!err.cityId}
                {...form.register("cityId")}
              >
                <NativeSelectOption value={0}>Choose city</NativeSelectOption>
                {cities.map((c) => (
                  <NativeSelectOption key={c.id} value={c.id}>
                    {c.name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <FieldError errors={[err.cityId]} />
            </Field>
            <Field data-invalid={!!err.areaName}>
              <FieldLabel htmlFor="areaName">Town / area</FieldLabel>
              <Input
                id="areaName"
                placeholder="e.g. Johar Town, Gulshan-e-Iqbal"
                autoComplete="address-level3"
                maxLength={80}
                aria-invalid={!!err.areaName}
                {...form.register("areaName")}
              />
              <FieldError errors={[err.areaName]} />
            </Field>
          </div>
          <Field data-invalid={!!err.addressLine}>
            <FieldLabel htmlFor="addressLine">House and street</FieldLabel>
            <Input id="addressLine" autoComplete="street-address" aria-invalid={!!err.addressLine} {...form.register("addressLine")} />
            <FieldError errors={[err.addressLine]} />
          </Field>
          <Field>
            <FieldLabel htmlFor="landmark">Nearby landmark (optional)</FieldLabel>
            <Input id="landmark" {...form.register("landmark")} />
          </Field>
        </FieldSet>

        <FieldSet>
          <FieldLegend>Documents</FieldLegend>
          <FieldDescription>Stored privately. Only you and GharSaathi reviewers can see them.</FieldDescription>
          {(["cnicFront", "cnicBack", "photo"] as const).map((kind) => (
            <Field key={kind} data-invalid={!!fileErrors[kind]}>
              <FieldLabel htmlFor={kind}>{DOC_LABELS[kind].label}</FieldLabel>
              <Input
                id={kind}
                type="file"
                accept={DOC_LABELS[kind].accept}
                capture={kind === "photo" ? "user" : undefined}
                aria-invalid={!!fileErrors[kind]}
                onChange={(e) => pickFile(kind, e.target.files?.[0])}
                className="h-auto py-2"
              />
              <FieldDescription>{DOC_LABELS[kind].hint}</FieldDescription>
              {fileErrors[kind] && <FieldError>{fileErrors[kind]}</FieldError>}
            </Field>
          ))}
        </FieldSet>

        <Controller
          control={form.control}
          name="consent"
          render={({ field, fieldState }) => (
            <Field orientation="horizontal" data-invalid={fieldState.invalid}>
              <Checkbox
                id="consent"
                checked={field.value === true}
                onCheckedChange={(checked) => field.onChange(checked === true)}
                aria-invalid={fieldState.invalid}
              />
              <FieldContent>
                <FieldLabel htmlFor="consent" className="font-normal leading-relaxed">
                  I consent to GharSaathi collecting my CNIC details, CNIC images, photograph and address so that
                  its staff can manually check my identity. I understand this is a manual document review by
                  GharSaathi, not NADRA or police verification.
                </FieldLabel>
                <FieldError errors={[fieldState.error]} />
              </FieldContent>
            </Field>
          )}
        />

        <Button type="submit" size="lg" disabled={pending} className="w-full sm:w-auto">
          {stage === "uploading" ? "Uploading documents…" : stage === "submitting" ? "Submitting…" : "Submit for verification"}
        </Button>
      </FieldGroup>
    </form>
  );
}
