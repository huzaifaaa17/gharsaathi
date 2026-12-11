"use server";

import { revalidatePath, updateTag } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { requireRole, requireUser } from "@/lib/auth/session";
import { PROVIDER_ROLES } from "@/lib/auth/roles";
import { dbFailure, failure, invalid, type ActionResult } from "@/lib/action-result";
import {
  addressSchema,
  avatarPathFor,
  basicProfileSchema,
  providerProfileSchema,
  seekerProfileSchema,
  type AddressInput,
  type BasicProfileInput,
  type ProviderProfileInput,
  type SeekerProfileInput,
} from "./schemas";

const refresh = () => {
  revalidatePath("/provider", "layout");
  revalidatePath("/customer", "layout");
};

export async function updateBasicProfileAction(input: BasicProfileInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = basicProfileSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const supabase = await createClient();
  const { error } = await supabase
    .from("profiles")
    .update({ display_name: parsed.data.displayName, city_id: parsed.data.cityId, area_name: parsed.data.areaName })
    .eq("id", user.id);
  if (error) return dbFailure(error, { "23503": "Choose a city from the list." });
  refresh();
  return { ok: true };
}

/** Stores the path of a photo the user just uploaded to their own avatars folder. */
export async function updateAvatarAction(path: string | null): Promise<ActionResult> {
  const user = await requireUser();
  if (path !== null && !avatarPathFor(user.id).test(path)) return failure("Invalid photo.");
  const supabase = await createClient();
  const { data: before } = await supabase.from("profiles").select("avatar_path").eq("id", user.id).single();
  const { error } = await supabase.from("profiles").update({ avatar_path: path }).eq("id", user.id);
  if (error) return dbFailure(error);
  // Remove the previous photo (owner-only storage policy); ignore failures.
  if (before?.avatar_path && before.avatar_path !== path) {
    await supabase.storage.from("avatars").remove([before.avatar_path]);
  }
  refresh();
  return { ok: true };
}

export async function updateProviderProfileAction(input: ProviderProfileInput): Promise<ActionResult> {
  const user = await requireRole(PROVIDER_ROLES);
  const parsed = providerProfileSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase
    .from("provider_profiles")
    .update({
      headline: d.headline,
      bio: d.bio || null,
      years_experience: d.yearsExperience,
      languages: d.languages,
      gender: d.gender,
      accepts_live_in: d.acceptsLiveIn,
      accepts_permanent: d.acceptsPermanent,
    })
    .eq("user_id", user.id);
  if (error) return dbFailure(error);
  refresh();
  return { ok: true };
}

/**
 * Shows or hides the profile in the marketplace. The database refuses to list
 * a provider whose identity is not verified, so an unverified profile can never
 * be published (let alone shown as verified).
 */
export async function setListedAction(listed: boolean): Promise<ActionResult> {
  const user = await requireRole(PROVIDER_ROLES);
  const supabase = await createClient();
  const { error } = await supabase.from("provider_profiles").update({ is_listed: listed }).eq("user_id", user.id);
  if (error) {
    return dbFailure(error, {
      GS001: "Your identity must be verified before your profile can be shown to customers.",
      "42501": "This account is suspended and cannot be shown to customers.",
    });
  }
  refresh();
  revalidatePath("/find", "layout");
  updateTag("featured-providers");
  return { ok: true };
}

export async function updateSeekerProfileAction(input: SeekerProfileInput): Promise<ActionResult> {
  const user = await requireRole(["customer"]);
  const parsed = seekerProfileSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase
    .from("seeker_profiles")
    .update({
      household_size: d.householdSize,
      has_elderly: d.hasElderly,
      has_children: d.hasChildren,
      has_pets: d.hasPets,
      care_notes: d.careNotes || null,
      preferred_languages: d.preferredLanguages,
    })
    .eq("user_id", user.id);
  if (error) return dbFailure(error);
  refresh();
  return { ok: true };
}

export async function addAddressAction(input: AddressInput): Promise<ActionResult> {
  const user = await requireUser();
  const parsed = addressSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error.flatten().fieldErrors);
  const d = parsed.data;
  const supabase = await createClient();
  const { count } = await supabase.from("addresses").select("id", { count: "exact", head: true }).eq("user_id", user.id);
  if ((count ?? 0) >= 10) return failure("You can save at most 10 addresses.");
  const { error } = await supabase.from("addresses").insert({
    user_id: user.id,
    label: d.label,
    address_line: d.addressLine,
    city_id: d.cityId,
    area_name: d.areaName,
    landmark: d.landmark || null,
    is_primary: (count ?? 0) === 0,
  });
  if (error) return dbFailure(error, { "23503": "Choose a city from the list." });
  refresh();
  return { ok: true };
}

/** Addresses used by bookings or the identity check cannot be deleted (FK); say so. */
export async function deleteAddressAction(addressId: string): Promise<ActionResult> {
  const user = await requireUser();
  const supabase = await createClient();
  const { error, count } = await supabase
    .from("addresses")
    .delete({ count: "exact" })
    .eq("id", addressId)
    .eq("user_id", user.id);
  if (error) {
    return dbFailure(error, {
      "23503": "This address is linked to a booking or your identity check, so it is kept for your records.",
    });
  }
  if (!count) return failure("Address not found.");
  refresh();
  return { ok: true };
}

export async function setPrimaryAddressAction(addressId: string): Promise<ActionResult> {
  const user = await requireUser();
  const supabase = await createClient();
  const { data: target } = await supabase.from("addresses").select("id").eq("id", addressId).eq("user_id", user.id).maybeSingle();
  if (!target) return failure("Address not found.");
  // One primary address per user (unique index): clear the old one first.
  const cleared = await supabase.from("addresses").update({ is_primary: false }).eq("user_id", user.id).eq("is_primary", true);
  if (cleared.error) return dbFailure(cleared.error);
  const { error } = await supabase.from("addresses").update({ is_primary: true }).eq("id", addressId).eq("user_id", user.id);
  if (error) return dbFailure(error);
  refresh();
  return { ok: true };
}
