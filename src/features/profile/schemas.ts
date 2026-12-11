import { z } from "zod";

/** Tidies whitespace the same way the database triggers do. */
const tidy = (s: string) => s.trim().replace(/\s+/g, " ");

export const areaNameSchema = z
  .string()
  .transform(tidy)
  .pipe(z.string().min(2, "Enter your town or area.").max(80, "Town or area is too long."));

const optionalText = (max: number, message?: string) =>
  z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().max(max, message ?? `Use at most ${max} characters.`))
    .optional()
    .default("");

/** "Urdu, English , Punjabi" → ["Urdu", "English", "Punjabi"] (unique, max 10). */
export const languagesSchema = z
  .string()
  .transform((s) => [...new Set(s.split(",").map(tidy).filter(Boolean))])
  .pipe(z.array(z.string().max(30, "Language names are at most 30 characters.")).max(10, "List at most 10 languages."));

export const basicProfileSchema = z.object({
  displayName: z.string().transform(tidy).pipe(z.string().min(2, "Enter your name.").max(80, "Name is too long.")),
  cityId: z.coerce.number().int().positive("Choose your city."),
  areaName: areaNameSchema,
});
export type BasicProfileInput = z.input<typeof basicProfileSchema>;

export const PROVIDER_GENDERS = ["female", "male", "other"] as const;

export const providerProfileSchema = z.object({
  headline: z.string().transform(tidy).pipe(z.string().min(5, "Write a short headline (at least 5 characters).").max(120)),
  bio: optionalText(2000),
  yearsExperience: z.coerce.number().int("Whole years only.").min(0).max(60, "At most 60 years."),
  languages: languagesSchema,
  gender: z.enum(PROVIDER_GENDERS).or(z.literal("")).transform((v) => (v === "" ? null : v)),
  acceptsLiveIn: z.boolean(),
  acceptsPermanent: z.boolean(),
});
export type ProviderProfileInput = z.input<typeof providerProfileSchema>;

export const seekerProfileSchema = z.object({
  householdSize: z
    .string()
    .trim()
    .transform((v) => (v === "" ? null : Number(v)))
    .pipe(z.number().int().min(1).max(30).nullable()),
  hasElderly: z.boolean(),
  hasChildren: z.boolean(),
  hasPets: z.boolean(),
  careNotes: optionalText(1000),
  preferredLanguages: languagesSchema,
});
export type SeekerProfileInput = z.input<typeof seekerProfileSchema>;

export const addressSchema = z.object({
  label: z.string().transform(tidy).pipe(z.string().min(1, "Give this address a name, e.g. Home.").max(40)),
  addressLine: z.string().transform(tidy).pipe(z.string().min(5, "Enter the house and street.").max(300)),
  cityId: z.coerce.number().int().positive("Choose a city."),
  areaName: areaNameSchema,
  landmark: optionalText(120),
});
export type AddressInput = z.input<typeof addressSchema>;

/** Avatars live at "<user id>/<random>.<ext>" in the public avatars bucket. */
export const AVATAR_TYPES = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" } as const;
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const avatarPathFor = (userId: string) =>
  new RegExp(`^${userId}/[0-9a-f-]{36}\\.(jpg|png|webp)$`);

export function validateAvatarFile(file: { type: string; size: number }): string | null {
  if (!(file.type in AVATAR_TYPES)) return "Use a JPG, PNG or WebP photo.";
  if (file.size > AVATAR_MAX_BYTES) return "The photo must be 2 MB or smaller.";
  return null;
}
