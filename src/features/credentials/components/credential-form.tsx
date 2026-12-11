"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel, FieldLegend, FieldSet } from "@/components/ui/field";
import { createClient } from "@/lib/supabase/client";
import { validateDocumentFile } from "@/features/verification/schemas";
import type { CredentialType } from "@/features/onboarding/status";
import { submitCredentialAction } from "../actions";
import type { MyCredential, Specialty } from "../queries";
import {
  CREDENTIAL_LABELS,
  MAX_SPECIALTIES,
  MAX_SUPPORTING_DOCUMENTS,
  QUALIFICATION_LEVELS,
  QUALIFICATION_LEVEL_LABELS,
  credentialDetailsSchema,
  credentialRole,
  isDegree,
  isRegistration,
  needsDocument,
  type CredentialDetailsInput,
} from "../schemas";

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };
const BUCKET = "professional-documents";

type Props = {
  userId: string;
  allowedTypes: readonly CredentialType[];
  defaultType: CredentialType;
  specialties: readonly Specialty[];
  /** Resubmitting a rejected / expired credential: same type, fresh documents. */
  resubmit?: MyCredential;
};

function defaultsFrom(type: CredentialType, c?: MyCredential): CredentialDetailsInput {
  return {
    credentialType: c?.type ?? type,
    title: c?.title ?? "",
    institution: c?.institution ?? "",
    qualificationLevel: c?.qualificationLevel ?? "",
    issuingBody: c?.issuingBody ?? "",
    registrationNumber: c?.registrationNumber ?? "",
    issuedOn: c?.issuedOn ?? "",
    expiresOn: "",
    referenceName: c?.referenceName ?? "",
    referencePhone: c?.referencePhone ?? "",
    referenceRelationship: c?.referenceRelationship ?? "",
    experienceYears: c?.experienceYears ?? "",
  };
}

export function CredentialForm({ userId, allowedTypes, defaultType, specialties, resubmit }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [formError, setFormError] = useState<string | null>(null);
  const [file, setFile] = useState<File | undefined>();
  const [fileError, setFileError] = useState<string | null>(null);
  const [extras, setExtras] = useState<File[]>([]);
  const [extrasError, setExtrasError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<string[]>(resubmit?.specialties ?? []);
  const [specialtyError, setSpecialtyError] = useState<string | null>(null);

  const form = useForm<CredentialDetailsInput>({
    resolver: zodResolver(credentialDetailsSchema),
    defaultValues: defaultsFrom(defaultType, resubmit),
  });
  const type = useWatch({ control: form.control, name: "credentialType" }) as CredentialType;
  const err = form.formState.errors;
  const isReference = type === "experience_reference";
  const degree = isDegree(type);
  const registration = isRegistration(type);
  const role = credentialRole(type);
  const options = specialties.filter((s) => s.role === role);
  const idp = resubmit ? `re-${resubmit.id.slice(0, 8)}-` : "";

  const pickFile = (f: File | undefined) => {
    setFile(f);
    setFileError(f ? validateDocumentFile(f, "cnicFront") : null);
  };
  const pickExtras = (list: FileList | null) => {
    const files = Array.from(list ?? []);
    setExtras(files);
    if (files.length > MAX_SUPPORTING_DOCUMENTS) return setExtrasError(`Attach at most ${MAX_SUPPORTING_DOCUMENTS} files.`);
    setExtrasError(files.map((f) => validateDocumentFile(f, "cnicFront")).find(Boolean) ?? null);
  };
  const toggle = (slug: string, on: boolean) => {
    setSpecialtyError(null);
    setChosen((prev) => {
      const next = on ? [...new Set([...prev, slug])] : prev.filter((s) => s !== slug);
      if (next.length > MAX_SPECIALTIES) {
        setSpecialtyError(`Choose at most ${MAX_SPECIALTIES}.`);
        return prev;
      }
      return next;
    });
  };

  const onSubmit = form.handleSubmit((values) => {
    setFormError(null);
    if (needsDocument(type)) {
      const problem = file ? validateDocumentFile(file, "cnicFront") : "Upload the certificate.";
      setFileError(problem);
      if (problem || extrasError) return;
    }

    startTransition(async () => {
      const supabase = createClient();
      const uploaded: string[] = [];
      const upload = async (f: File) => {
        const path = `${userId}/${crypto.randomUUID()}.${EXT[f.type]}`;
        const { error } = await supabase.storage.from(BUCKET).upload(path, f, { contentType: f.type, upsert: false });
        if (error) throw error;
        uploaded.push(path);
        return path;
      };

      let documentPath: string | undefined;
      let supportingDocumentPaths: string[] = [];
      try {
        if (needsDocument(type) && file) {
          documentPath = await upload(file);
          supportingDocumentPaths = await Promise.all(extras.map(upload));
        }
      } catch {
        if (uploaded.length) await supabase.storage.from(BUCKET).remove(uploaded);
        setFormError("Upload failed. Check your connection and try again.");
        return;
      }

      const result = await submitCredentialAction({
        ...values,
        specialties: degree ? chosen : [],
        documentPath,
        supportingDocumentPaths,
        credentialId: resubmit?.id,
      });
      if (!result.ok) {
        if (uploaded.length) await supabase.storage.from(BUCKET).remove(uploaded);
        setFormError(result.error);
        for (const [name, messages] of Object.entries(result.fieldErrors ?? {})) {
          if (!messages?.[0]) continue;
          if (name === "specialties") setSpecialtyError(messages[0]);
          else if (name === "supportingDocumentPaths") setExtrasError(messages[0]);
          else form.setError(name as keyof CredentialDetailsInput, { message: messages[0] });
        }
        return;
      }
      toast.success(resubmit ? "Resubmitted. We will review it again." : "Submitted. We will review it soon.");
      if (!resubmit) {
        form.reset(defaultsFrom(defaultType));
        setFile(undefined);
        setExtras([]);
        setChosen([]);
      }
      router.refresh();
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <Alert>
          <AlertTitle>Development build</AlertTitle>
          <AlertDescription>
            Use dummy details and sample files only. Never upload real certificates or real registration numbers to a test system.
          </AlertDescription>
        </Alert>
        {formError && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{formError}</AlertDescription>
          </Alert>
        )}

        <Field data-invalid={!!err.credentialType}>
          <FieldLabel htmlFor={`${idp}credentialType`}>Credential type</FieldLabel>
          <NativeSelect id={`${idp}credentialType`} disabled={!!resubmit} aria-invalid={!!err.credentialType} {...form.register("credentialType")}>
            {(resubmit ? [resubmit.type] : allowedTypes).map((t) => (
              <NativeSelectOption key={t} value={t}>
                {CREDENTIAL_LABELS[t]}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <FieldError errors={[err.credentialType]} />
        </Field>

        <Field data-invalid={!!err.title}>
          <FieldLabel htmlFor={`${idp}title`}>
            {isReference ? "Job title / duties" : registration ? "Registration title" : "Qualification name"}
          </FieldLabel>
          <Input
            id={`${idp}title`}
            placeholder={isReference ? "e.g. Cook and housekeeper" : registration ? "e.g. Registered Nurse" : "e.g. BSc Nursing, Diploma in General Nursing, DPT"}
            aria-invalid={!!err.title}
            {...form.register("title")}
          />
          <FieldError errors={[err.title]} />
        </Field>

        {degree && (
          <FieldSet>
            <FieldLegend variant="label">Qualification</FieldLegend>
            <Field data-invalid={!!err.institution}>
              <FieldLabel htmlFor={`${idp}institution`}>Institution</FieldLabel>
              <Input id={`${idp}institution`} placeholder="College or university that awarded it" aria-invalid={!!err.institution} {...form.register("institution")} />
              <FieldError errors={[err.institution]} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={!!err.qualificationLevel}>
                <FieldLabel htmlFor={`${idp}level`}>Level</FieldLabel>
                <NativeSelect id={`${idp}level`} aria-invalid={!!err.qualificationLevel} {...form.register("qualificationLevel")}>
                  <NativeSelectOption value="">Choose…</NativeSelectOption>
                  {QUALIFICATION_LEVELS.map((l) => (
                    <NativeSelectOption key={l} value={l}>
                      {QUALIFICATION_LEVEL_LABELS[l]}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
                <FieldError errors={[err.qualificationLevel]} />
              </Field>
              <Field data-invalid={!!err.issuedOn}>
                <FieldLabel htmlFor={`${idp}issuedOn`}>Completed on</FieldLabel>
                <Input id={`${idp}issuedOn`} type="date" aria-invalid={!!err.issuedOn} {...form.register("issuedOn")} />
                <FieldError errors={[err.issuedOn]} />
              </Field>
              <Field data-invalid={!!err.experienceYears}>
                <FieldLabel htmlFor={`${idp}experience`}>Years of professional experience</FieldLabel>
                <Input id={`${idp}experience`} type="number" min={0} max={60} inputMode="numeric" aria-invalid={!!err.experienceYears} {...form.register("experienceYears")} />
                <FieldError errors={[err.experienceYears]} />
              </Field>
            </div>
            {options.length > 0 && (
              <Field data-invalid={!!specialtyError}>
                <FieldLabel>{role === "physiotherapist" ? "Rehabilitation specialties" : "Specialties"} (optional)</FieldLabel>
                <div className="grid gap-2 sm:grid-cols-2">
                  {options.map((s) => (
                    <label key={s.slug} className="flex items-center gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={chosen.includes(s.slug)}
                        onChange={(e) => toggle(s.slug, e.target.checked)}
                      />
                      {s.name}
                    </label>
                  ))}
                </div>
                <FieldDescription>Shown to customers only after the qualification is approved.</FieldDescription>
                {specialtyError && <FieldError>{specialtyError}</FieldError>}
              </Field>
            )}
          </FieldSet>
        )}

        {registration && (
          <FieldSet>
            <FieldLegend variant="label">Registration</FieldLegend>
            <Field data-invalid={!!err.issuingBody}>
              <FieldLabel htmlFor={`${idp}issuingBody`}>Registering council</FieldLabel>
              <Input
                id={`${idp}issuingBody`}
                placeholder={type === "nursing_registration" ? "e.g. Pakistan Nursing & Midwifery Council (PNMC)" : "e.g. Allied Health Professionals Council"}
                aria-invalid={!!err.issuingBody}
                {...form.register("issuingBody")}
              />
              <FieldError errors={[err.issuingBody]} />
            </Field>
            <Field data-invalid={!!err.registrationNumber}>
              <FieldLabel htmlFor={`${idp}registrationNumber`}>Registration number</FieldLabel>
              <Input id={`${idp}registrationNumber`} dir="ltr" autoComplete="off" aria-invalid={!!err.registrationNumber} {...form.register("registrationNumber")} />
              <FieldDescription>Exactly as printed on your registration. We check it with the council; it is never shown to customers.</FieldDescription>
              <FieldError errors={[err.registrationNumber]} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={!!err.issuedOn}>
                <FieldLabel htmlFor={`${idp}regIssued`}>Registered on (optional)</FieldLabel>
                <Input id={`${idp}regIssued`} type="date" aria-invalid={!!err.issuedOn} {...form.register("issuedOn")} />
                <FieldError errors={[err.issuedOn]} />
              </Field>
              <Field data-invalid={!!err.expiresOn}>
                <FieldLabel htmlFor={`${idp}regExpires`}>Valid until (if shown)</FieldLabel>
                <Input id={`${idp}regExpires`} type="date" aria-invalid={!!err.expiresOn} {...form.register("expiresOn")} />
                <FieldError errors={[err.expiresOn]} />
              </Field>
            </div>
          </FieldSet>
        )}

        {type === "other_certificate" && (
          <FieldSet>
            <FieldLegend variant="label">Issuer</FieldLegend>
            <Field data-invalid={!!err.issuingBody}>
              <FieldLabel htmlFor={`${idp}otherBody`}>Issued by (optional)</FieldLabel>
              <Input id={`${idp}otherBody`} aria-invalid={!!err.issuingBody} {...form.register("issuingBody")} />
              <FieldError errors={[err.issuingBody]} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field data-invalid={!!err.issuedOn}>
                <FieldLabel htmlFor={`${idp}otherIssued`}>Issued on (optional)</FieldLabel>
                <Input id={`${idp}otherIssued`} type="date" aria-invalid={!!err.issuedOn} {...form.register("issuedOn")} />
                <FieldError errors={[err.issuedOn]} />
              </Field>
              <Field data-invalid={!!err.expiresOn}>
                <FieldLabel htmlFor={`${idp}otherExpires`}>Expires on (optional)</FieldLabel>
                <Input id={`${idp}otherExpires`} type="date" aria-invalid={!!err.expiresOn} {...form.register("expiresOn")} />
                <FieldError errors={[err.expiresOn]} />
              </Field>
            </div>
          </FieldSet>
        )}

        {isReference && (
          <FieldSet>
            <FieldLegend variant="label">Reference</FieldLegend>
            <Field data-invalid={!!err.referenceName}>
              <FieldLabel htmlFor={`${idp}referenceName`}>Name</FieldLabel>
              <Input id={`${idp}referenceName`} aria-invalid={!!err.referenceName} {...form.register("referenceName")} />
              <FieldError errors={[err.referenceName]} />
            </Field>
            <Field data-invalid={!!err.referencePhone}>
              <FieldLabel htmlFor={`${idp}referencePhone`}>Mobile number</FieldLabel>
              <Input id={`${idp}referencePhone`} type="tel" inputMode="tel" dir="ltr" placeholder="0300 1234567" aria-invalid={!!err.referencePhone} {...form.register("referencePhone")} />
              <FieldError errors={[err.referencePhone]} />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${idp}referenceRelationship`}>Relationship (optional)</FieldLabel>
              <Input id={`${idp}referenceRelationship`} placeholder="e.g. Former employer" {...form.register("referenceRelationship")} />
            </Field>
            <Field data-invalid={!!err.experienceYears}>
              <FieldLabel htmlFor={`${idp}refYears`}>Years worked (optional)</FieldLabel>
              <Input id={`${idp}refYears`} type="number" min={0} max={60} inputMode="numeric" aria-invalid={!!err.experienceYears} {...form.register("experienceYears")} />
              <FieldError errors={[err.experienceYears]} />
            </Field>
          </FieldSet>
        )}

        {needsDocument(type) && (
          <>
            <Field data-invalid={!!fileError}>
              <FieldLabel htmlFor={`${idp}document`}>{registration ? "Registration certificate" : "Certificate"}</FieldLabel>
              <Input
                id={`${idp}document`}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                aria-invalid={!!fileError}
                onChange={(e) => pickFile(e.target.files?.[0])}
                className="h-auto py-2"
              />
              <FieldDescription>JPG, PNG, WebP or PDF, up to 5 MB. Stored privately for GharSaathi reviewers only.</FieldDescription>
              {fileError && <FieldError>{fileError}</FieldError>}
            </Field>
            <Field data-invalid={!!extrasError}>
              <FieldLabel htmlFor={`${idp}extras`}>Supporting certificates (optional, up to {MAX_SUPPORTING_DOCUMENTS})</FieldLabel>
              <Input
                id={`${idp}extras`}
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,application/pdf"
                aria-invalid={!!extrasError}
                onChange={(e) => pickExtras(e.target.files)}
                className="h-auto py-2"
              />
              <FieldDescription>e.g. transcript, internship or experience certificate. {extras.length ? `${extras.length} selected.` : ""}</FieldDescription>
              {extrasError && <FieldError>{extrasError}</FieldError>}
            </Field>
          </>
        )}

        <Button type="submit" size="lg" disabled={pending} className="w-full">
          {pending ? "Submitting…" : resubmit ? "Resubmit for review" : "Submit for review"}
        </Button>
      </FieldGroup>
    </form>
  );
}
