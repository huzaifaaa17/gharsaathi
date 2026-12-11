"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { createClient } from "@/lib/supabase/client";
import { validateDocumentFile } from "@/features/verification/schemas";
import { filePoliceApplicationAction, startPoliceVerificationAction, submitPoliceEvidenceAction } from "../actions";
import {
  karachiToday,
  policeApplicationSchema,
  policeEvidenceDetailsSchema,
  type PoliceApplicationInput,
  type PoliceEvidenceDetailsInput,
} from "../schemas";

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const BUCKET = "police-documents";

function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <Alert variant="destructive" role="alert">
      <AlertDescription>{message}</AlertDescription>
    </Alert>
  );
}

export function StartPoliceButton() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-3">
      <FormError message={error} />
      <Button
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await startPoliceVerificationAction();
            if (!result.ok) return setError(result.error);
            toast.success("Police verification started.");
            router.refresh();
          })
        }
      >
        Start police verification
      </Button>
    </div>
  );
}

type Defaults = { authority?: string | null; district?: string | null };

export function PoliceApplicationForm({ defaults }: { defaults: Defaults & { applicationReference?: string | null; appliedOn?: string | null } }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<PoliceApplicationInput>({
    resolver: zodResolver(policeApplicationSchema),
    defaultValues: {
      authority: defaults.authority ?? "",
      district: defaults.district ?? "",
      applicationReference: defaults.applicationReference ?? "",
      appliedOn: defaults.appliedOn ?? "",
    },
  });
  const err = form.formState.errors;

  const onSubmit = form.handleSubmit((values) => {
    setError(null);
    startTransition(async () => {
      const result = await filePoliceApplicationAction(values);
      if (!result.ok) {
        setError(result.error);
        for (const [name, messages] of Object.entries(result.fieldErrors ?? {})) {
          if (messages?.[0]) form.setError(name as keyof PoliceApplicationInput, { message: messages[0] });
        }
        return;
      }
      toast.success("Saved. Upload the certificate when you receive it.");
      router.refresh();
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <FormError message={error} />
        <Field data-invalid={!!err.authority}>
          <FieldLabel htmlFor="app-authority">Police office applied to</FieldLabel>
          <Input id="app-authority" placeholder="e.g. Police Khidmat Markaz, Liberty" aria-invalid={!!err.authority} {...form.register("authority")} />
          <FieldError errors={[err.authority]} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={!!err.district}>
            <FieldLabel htmlFor="app-district">District</FieldLabel>
            <Input id="app-district" aria-invalid={!!err.district} {...form.register("district")} />
            <FieldError errors={[err.district]} />
          </Field>
          <Field data-invalid={!!err.appliedOn}>
            <FieldLabel htmlFor="app-date">Date applied</FieldLabel>
            <Input id="app-date" type="date" max={karachiToday()} aria-invalid={!!err.appliedOn} {...form.register("appliedOn")} />
            <FieldError errors={[err.appliedOn]} />
          </Field>
        </div>
        <Field data-invalid={!!err.applicationReference}>
          <FieldLabel htmlFor="app-ref">Application / tracking number</FieldLabel>
          <Input id="app-ref" dir="ltr" aria-invalid={!!err.applicationReference} {...form.register("applicationReference")} />
          <FieldError errors={[err.applicationReference]} />
        </Field>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving…" : "I have applied to the police"}
        </Button>
      </FieldGroup>
    </form>
  );
}

export function PoliceEvidenceForm({ userId, defaults }: { userId: string; defaults: Defaults }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | undefined>();
  const [fileError, setFileError] = useState<string | null>(null);
  const form = useForm<PoliceEvidenceDetailsInput>({
    resolver: zodResolver(policeEvidenceDetailsSchema),
    defaultValues: { authority: defaults.authority ?? "", district: defaults.district ?? "", referenceNumber: "", verifiedOn: "", expiresOn: "" },
  });
  const err = form.formState.errors;

  const pickFile = (f: File | undefined) => {
    setFile(f);
    setFileError(f ? validateDocumentFile(f, "cnicFront") : "Upload the certificate.");
  };

  const onSubmit = form.handleSubmit((values) => {
    setError(null);
    const problem = file ? validateDocumentFile(file, "cnicFront") : "Upload the certificate.";
    setFileError(problem);
    if (problem || !file) return;

    startTransition(async () => {
      const supabase = createClient();
      const documentPath = `${userId}/${crypto.randomUUID()}.${EXT[file.type]}`;
      const upload = await supabase.storage.from(BUCKET).upload(documentPath, file, { contentType: file.type, upsert: false });
      if (upload.error) {
        setError("Upload failed. Check your connection and try again.");
        return;
      }
      const result = await submitPoliceEvidenceAction({ ...values, documentPath });
      if (!result.ok) {
        await supabase.storage.from(BUCKET).remove([documentPath]);
        setError(result.error);
        for (const [name, messages] of Object.entries(result.fieldErrors ?? {})) {
          if (messages?.[0]) form.setError(name as keyof PoliceEvidenceDetailsInput, { message: messages[0] });
        }
        return;
      }
      toast.success("Submitted. We will confirm it with the issuing authority.");
      router.refresh();
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <Alert>
          <AlertDescription>Development build: use dummy details and sample files only. Never upload a real police certificate.</AlertDescription>
        </Alert>
        <FormError message={error} />
        <Field data-invalid={!!err.authority}>
          <FieldLabel htmlFor="ev-authority">Issued by</FieldLabel>
          <Input id="ev-authority" placeholder="e.g. Police Khidmat Markaz Lahore" aria-invalid={!!err.authority} {...form.register("authority")} />
          <FieldError errors={[err.authority]} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field data-invalid={!!err.district}>
            <FieldLabel htmlFor="ev-district">District</FieldLabel>
            <Input id="ev-district" aria-invalid={!!err.district} {...form.register("district")} />
            <FieldError errors={[err.district]} />
          </Field>
          <Field data-invalid={!!err.referenceNumber}>
            <FieldLabel htmlFor="ev-ref">Certificate / reference number</FieldLabel>
            <Input id="ev-ref" dir="ltr" aria-invalid={!!err.referenceNumber} {...form.register("referenceNumber")} />
            <FieldError errors={[err.referenceNumber]} />
          </Field>
          <Field data-invalid={!!err.verifiedOn}>
            <FieldLabel htmlFor="ev-date">Date on the certificate</FieldLabel>
            <Input id="ev-date" type="date" max={karachiToday()} aria-invalid={!!err.verifiedOn} {...form.register("verifiedOn")} />
            <FieldError errors={[err.verifiedOn]} />
          </Field>
          <Field data-invalid={!!err.expiresOn}>
            <FieldLabel htmlFor="ev-expiry">Valid until (if shown)</FieldLabel>
            <Input id="ev-expiry" type="date" aria-invalid={!!err.expiresOn} {...form.register("expiresOn")} />
            <FieldError errors={[err.expiresOn]} />
          </Field>
        </div>
        <Field data-invalid={!!fileError}>
          <FieldLabel htmlFor="ev-file">Certificate (photo or PDF)</FieldLabel>
          <Input
            id="ev-file"
            type="file"
            accept="image/jpeg,image/png,image/webp,application/pdf"
            aria-invalid={!!fileError}
            onChange={(e) => pickFile(e.target.files?.[0])}
          />
          <FieldDescription>Stored privately. Only you and GharSaathi reviewers can open it. Up to 5 MB.</FieldDescription>
          {fileError && <FieldError>{fileError}</FieldError>}
        </Field>
        <Button type="submit" disabled={pending}>
          {pending ? "Submitting…" : "Submit certificate for review"}
        </Button>
      </FieldGroup>
    </form>
  );
}
