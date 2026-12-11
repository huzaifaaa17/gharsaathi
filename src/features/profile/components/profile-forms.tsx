"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { FieldGroup } from "@/components/ui/field";
import { CheckboxRow, FormError, FormField } from "@/components/shared/form-field";
import { UserAvatar } from "@/components/shared/user-avatar";
import { useActionForm } from "@/components/shared/use-action-form";
import { createClient } from "@/lib/supabase/client";
import {
  addAddressAction,
  updateAvatarAction,
  updateBasicProfileAction,
  updateProviderProfileAction,
  updateSeekerProfileAction,
} from "../actions";
import {
  AVATAR_TYPES,
  PROVIDER_GENDERS,
  addressSchema,
  basicProfileSchema,
  providerProfileSchema,
  seekerProfileSchema,
  validateAvatarFile,
} from "../schemas";
import type { MyProfile, MyProviderProfile, MySeekerProfile } from "../queries";

type City = { id: number; name: string };

function CitySelect({ id, cities, ...props }: { id: string; cities: readonly City[] } & Omit<React.ComponentProps<"select">, "size">) {
  return (
    <NativeSelect id={id} className="w-full" {...props}>
      <NativeSelectOption value="">Choose a city…</NativeSelectOption>
      {cities.map((c) => (
        <NativeSelectOption key={c.id} value={c.id}>
          {c.name}
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}

export function AvatarUpload({ profile }: { profile: MyProfile }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const upload = (file: File | undefined) => {
    if (!file) return;
    const problem = validateAvatarFile(file);
    setError(problem);
    if (problem) return;
    start(async () => {
      const supabase = createClient();
      const path = `${profile.id}/${crypto.randomUUID()}.${AVATAR_TYPES[file.type as keyof typeof AVATAR_TYPES]}`;
      const { error: uploadError } = await supabase.storage.from("avatars").upload(path, file, { contentType: file.type });
      if (uploadError) return setError("Upload failed. Please try again.");
      const result = await updateAvatarAction(path);
      if (!result.ok) {
        await supabase.storage.from("avatars").remove([path]);
        return setError(result.error);
      }
      toast.success("Photo updated.");
      router.refresh();
    });
  };

  return (
    <div className="flex items-center gap-4">
      <UserAvatar name={profile.displayName} url={profile.avatarUrl} size="lg" />
      <div className="flex flex-col gap-2">
        <input
          ref={input}
          id="avatar-file"
          type="file"
          accept={Object.keys(AVATAR_TYPES).join(",")}
          className="sr-only"
          onChange={(e) => upload(e.target.files?.[0])}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={pending} onClick={() => input.current?.click()}>
            {pending ? "Uploading…" : profile.avatarUrl ? "Change photo" : "Add a photo"}
          </Button>
          {profile.avatarUrl && (
            <Button
              type="button"
              variant="ghost"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await updateAvatarAction(null);
                  if (!r.ok) return setError(r.error);
                  router.refresh();
                })
              }
            >
              Remove
            </Button>
          )}
        </div>
        <p className="text-sm text-muted-foreground">A clear face photo, JPG/PNG/WebP up to 2 MB. Shown publicly.</p>
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}

export function BasicProfileForm({ profile, cities }: { profile: MyProfile; cities: readonly City[] }) {
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: basicProfileSchema,
    defaultValues: { displayName: profile.displayName, cityId: profile.cityId ?? "", areaName: profile.areaName ?? "" },
    action: updateBasicProfileAction,
    success: "Profile saved.",
  });
  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <FormError message={formError} />
        <FormField id="displayName" label="Name shown to others" error={errors.displayName}>
          <Input id="displayName" autoComplete="name" aria-invalid={!!errors.displayName} {...form.register("displayName")} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="cityId" label="City" error={errors.cityId}>
            <CitySelect id="cityId" cities={cities} aria-invalid={!!errors.cityId} {...form.register("cityId")} />
          </FormField>
          <FormField id="areaName" label="Town or area" error={errors.areaName} description="General location only, e.g. Gulberg III. Never your house address.">
            <Input id="areaName" aria-invalid={!!errors.areaName} {...form.register("areaName")} />
          </FormField>
        </div>
        <Button type="submit" disabled={pending} className="w-fit">
          {pending ? "Saving…" : "Save"}
        </Button>
      </FieldGroup>
    </form>
  );
}

export function ProviderProfileForm({ profile, showLiveIn }: { profile: MyProviderProfile; showLiveIn: boolean }) {
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: providerProfileSchema,
    defaultValues: {
      headline: profile.headline,
      bio: profile.bio ?? "",
      yearsExperience: profile.yearsExperience,
      languages: profile.languages.join(", "),
      gender: profile.gender ?? "",
      acceptsLiveIn: profile.acceptsLiveIn,
      acceptsPermanent: profile.acceptsPermanent,
    },
    action: updateProviderProfileAction,
    success: "Profile saved.",
  });
  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <FormError message={formError} />
        <FormField id="headline" label="Headline" error={errors.headline} description="One line customers see first, e.g. “Experienced cook, Pakistani and continental”.">
          <Input id="headline" maxLength={120} aria-invalid={!!errors.headline} {...form.register("headline")} />
        </FormField>
        <FormField id="bio" label="About you" error={errors.bio} description="Your experience and how you work. Do not include your phone number or address.">
          <Textarea id="bio" rows={5} maxLength={2000} aria-invalid={!!errors.bio} {...form.register("bio")} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-3">
          <FormField id="yearsExperience" label="Years of experience" error={errors.yearsExperience}>
            <Input id="yearsExperience" type="number" inputMode="numeric" min={0} max={60} aria-invalid={!!errors.yearsExperience} {...form.register("yearsExperience")} />
          </FormField>
          <FormField id="languages" label="Languages" error={errors.languages} description="Separate with commas.">
            <Input id="languages" placeholder="Urdu, English, Punjabi" aria-invalid={!!errors.languages} {...form.register("languages")} />
          </FormField>
          <FormField id="gender" label="Gender (optional)" error={errors.gender} description="Some families ask for this.">
            <NativeSelect id="gender" className="w-full" {...form.register("gender")}>
              <NativeSelectOption value="">Prefer not to say</NativeSelectOption>
              {PROVIDER_GENDERS.map((g) => (
                <NativeSelectOption key={g} value={g}>
                  {g[0]!.toUpperCase() + g.slice(1)}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          </FormField>
        </div>
        {showLiveIn && (
          <fieldset className="flex flex-col gap-3">
            <legend className="mb-2 text-sm font-medium">Long-term work</legend>
            <CheckboxRow id="acceptsPermanent" label="I am open to permanent / monthly jobs" {...form.register("acceptsPermanent")} />
            <CheckboxRow id="acceptsLiveIn" label="I am open to live-in jobs" description="You live at the family's home with a room and meals provided." {...form.register("acceptsLiveIn")} />
          </fieldset>
        )}
        <Button type="submit" disabled={pending} className="w-fit">
          {pending ? "Saving…" : "Save"}
        </Button>
      </FieldGroup>
    </form>
  );
}

export function SeekerProfileForm({ profile }: { profile: MySeekerProfile | null }) {
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: seekerProfileSchema,
    defaultValues: {
      householdSize: profile?.householdSize?.toString() ?? "",
      hasElderly: profile?.hasElderly ?? false,
      hasChildren: profile?.hasChildren ?? false,
      hasPets: profile?.hasPets ?? false,
      careNotes: profile?.careNotes ?? "",
      preferredLanguages: profile?.preferredLanguages.join(", ") ?? "",
    },
    action: updateSeekerProfileAction,
    success: "Household details saved.",
  });
  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <FormError message={formError} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="householdSize" label="People in the household" error={errors.householdSize}>
            <Input id="householdSize" type="number" inputMode="numeric" min={1} max={30} {...form.register("householdSize")} />
          </FormField>
          <FormField id="preferredLanguages" label="Preferred languages" error={errors.preferredLanguages} description="Separate with commas.">
            <Input id="preferredLanguages" {...form.register("preferredLanguages")} />
          </FormField>
        </div>
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-2 text-sm font-medium">At home</legend>
          <CheckboxRow id="hasElderly" label="Elderly family members" {...form.register("hasElderly")} />
          <CheckboxRow id="hasChildren" label="Children" {...form.register("hasChildren")} />
          <CheckboxRow id="hasPets" label="Pets" {...form.register("hasPets")} />
        </fieldset>
        <FormField id="careNotes" label="Care notes" error={errors.careNotes} description="Shared with a provider only after they accept your booking.">
          <Textarea id="careNotes" rows={3} maxLength={1000} {...form.register("careNotes")} />
        </FormField>
        <Button type="submit" disabled={pending} className="w-fit">
          {pending ? "Saving…" : "Save"}
        </Button>
      </FieldGroup>
    </form>
  );
}

export function AddressForm({ cities }: { cities: readonly City[] }) {
  const { form, onSubmit, pending, formError, errors } = useActionForm({
    schema: addressSchema,
    defaultValues: { label: "Home", addressLine: "", cityId: "", areaName: "", landmark: "" },
    action: addAddressAction,
    success: "Address added.",
    resetOnSuccess: true,
  });
  return (
    <form onSubmit={onSubmit} noValidate>
      <FieldGroup>
        <FormError message={formError} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="addr-label" label="Name" error={errors.label}>
            <Input id="addr-label" placeholder="Home, Parents' house…" {...form.register("label")} />
          </FormField>
          <FormField id="addr-city" label="City" error={errors.cityId}>
            <CitySelect id="addr-city" cities={cities} {...form.register("cityId")} />
          </FormField>
        </div>
        <FormField id="addr-line" label="House and street" error={errors.addressLine}>
          <Input id="addr-line" autoComplete="street-address" {...form.register("addressLine")} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="addr-area" label="Town or area" error={errors.areaName}>
            <Input id="addr-area" {...form.register("areaName")} />
          </FormField>
          <FormField id="addr-landmark" label="Landmark (optional)" error={errors.landmark}>
            <Input id="addr-landmark" {...form.register("landmark")} />
          </FormField>
        </div>
        <p className="text-sm text-muted-foreground">
          Your full address is private. A provider sees it only after accepting your booking.
        </p>
        <Button type="submit" disabled={pending} className="w-fit">
          {pending ? "Saving…" : "Add address"}
        </Button>
      </FieldGroup>
    </form>
  );
}
