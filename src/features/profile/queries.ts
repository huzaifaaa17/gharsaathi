import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { avatarUrl } from "@/lib/supabase/public";
import { requireUser } from "@/lib/auth/session";
import type { Enums } from "@/types/database";

export type MyProfile = {
  id: string;
  displayName: string;
  avatarPath: string | null;
  avatarUrl: string | null;
  cityId: number | null;
  areaName: string | null;
};

export type MyProviderProfile = {
  headline: string;
  bio: string | null;
  yearsExperience: number;
  languages: string[];
  gender: Enums<"provider_gender"> | null;
  acceptsLiveIn: boolean;
  acceptsPermanent: boolean;
  isListed: boolean;
  ratingAvg: number;
  ratingCount: number;
};

export type MySeekerProfile = {
  householdSize: number | null;
  hasElderly: boolean;
  hasChildren: boolean;
  hasPets: boolean;
  careNotes: string | null;
  preferredLanguages: string[];
};

export type MyAddress = {
  id: string;
  label: string;
  addressLine: string;
  cityId: number;
  cityName: string;
  areaName: string;
  landmark: string | null;
  isPrimary: boolean;
};

export const getMyProfile = cache(async (): Promise<MyProfile> => {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("display_name, avatar_path, city_id, area_name")
    .eq("id", user.id)
    .single();
  return {
    id: user.id,
    displayName: data?.display_name ?? user.displayName,
    avatarPath: data?.avatar_path ?? null,
    avatarUrl: avatarUrl(data?.avatar_path),
    cityId: data?.city_id ?? null,
    areaName: data?.area_name ?? null,
  };
});

export const getMyProviderProfile = cache(async (): Promise<MyProviderProfile | null> => {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from("provider_profiles")
    .select("headline, bio, years_experience, languages, gender, accepts_live_in, accepts_permanent, is_listed, rating_avg, rating_count")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!data) return null;
  return {
    headline: data.headline,
    bio: data.bio,
    yearsExperience: data.years_experience,
    languages: data.languages,
    gender: data.gender,
    acceptsLiveIn: data.accepts_live_in,
    acceptsPermanent: data.accepts_permanent,
    isListed: data.is_listed,
    ratingAvg: Number(data.rating_avg),
    ratingCount: data.rating_count,
  };
});

export const getMySeekerProfile = cache(async (): Promise<MySeekerProfile | null> => {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from("seeker_profiles")
    .select("household_size, has_elderly, has_children, has_pets, care_notes, preferred_languages")
    .eq("user_id", user.id)
    .maybeSingle();
  if (!data) return null;
  return {
    householdSize: data.household_size,
    hasElderly: data.has_elderly,
    hasChildren: data.has_children,
    hasPets: data.has_pets,
    careNotes: data.care_notes,
    preferredLanguages: data.preferred_languages,
  };
});

/** The signed-in user's own addresses (RLS: owner only). */
export const getMyAddresses = cache(async (): Promise<MyAddress[]> => {
  const user = await requireUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from("addresses")
    .select("id, label, address_line, city_id, area_name, landmark, is_primary, cities(name)")
    .eq("user_id", user.id)
    .order("is_primary", { ascending: false })
    .order("created_at");
  return (data ?? []).map((a) => ({
    id: a.id,
    label: a.label,
    addressLine: a.address_line,
    cityId: a.city_id,
    cityName: a.cities?.name ?? "",
    areaName: a.area_name,
    landmark: a.landmark,
    isPrimary: a.is_primary,
  }));
});
