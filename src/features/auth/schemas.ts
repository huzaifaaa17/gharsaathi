import { z } from "zod";
import { normalizePakistaniMobile } from "./phone";

/** Roles a user may pick for themselves. `admin` is never self-selectable. */
export const SIGNUP_ROLES = ["customer", "house_helper", "nurse", "physiotherapist"] as const;
export type SignupRole = (typeof SIGNUP_ROLES)[number];

export const PASSWORD_MIN = 8;
/** bcrypt (used by Supabase Auth) ignores bytes after 72. */
export const PASSWORD_MAX = 72;

/** A short deny-list of passwords that pass the character rules but are guessed first. */
const COMMON_PASSWORDS = new Set([
  "password1", "password12", "password123", "passw0rd", "qwerty123", "qwerty1234", "abc12345", "abcd1234",
  "pakistan1", "pakistan123", "pakistan786", "welcome1", "welcome123", "letmein1", "admin123", "iloveyou1",
  "12345678a", "1q2w3e4r", "zaq12wsx", "gharsaathi1", "gharsathi1", "lahore123", "karachi123",
]);

export const email = z.string().trim().toLowerCase().pipe(z.email("Enter a valid email address."));

export const phone = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const normalized = normalizePakistaniMobile(v);
    if (!normalized) {
      ctx.addIssue({ code: "custom", message: "Enter a Pakistani mobile number, e.g. 0300 1234567." });
      return z.NEVER;
    }
    return normalized;
  });

/**
 * Password rules (mirrored in Supabase Auth settings: minimum 8,
 * lower + upper + digits). Checked on the server before Supabase sees it.
 */
export const password = z
  .string()
  .min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`)
  .max(PASSWORD_MAX, `Use at most ${PASSWORD_MAX} characters.`)
  .refine((v) => /[a-z]/.test(v), "Include a lowercase letter.")
  .refine((v) => /[A-Z]/.test(v), "Include an uppercase letter.")
  .refine((v) => /\d/.test(v), "Include a number.")
  .refine((v) => v.trim() === v, "Do not start or end with a space.")
  .refine((v) => !COMMON_PASSWORDS.has(v.toLowerCase()), "This password is too common. Choose another.");

/** Strength hints for the live checklist in the form (never used for security). */
export function passwordChecks(value: string) {
  return {
    length: value.length >= PASSWORD_MIN,
    lower: /[a-z]/.test(value),
    upper: /[A-Z]/.test(value),
    digit: /\d/.test(value),
  };
}

// Runs even while other fields are invalid, so a mismatch shows up immediately.
const passwordsMatch = {
  path: ["confirmPassword"],
  message: "Passwords do not match.",
  when: ({ value }: { value: unknown }) => {
    const v = value as { password?: unknown; confirmPassword?: unknown } | null;
    return typeof v?.password === "string" && typeof v?.confirmPassword === "string" && v.confirmPassword !== "";
  },
};

export const signupSchema = z
  .object({
    displayName: z.string().trim().min(2, "Enter your name (at least 2 characters).").max(80, "Name is too long."),
    email,
    phone,
    role: z.enum(SIGNUP_ROLES, { message: "Choose how you want to use GharSaathi." }),
    password,
    confirmPassword: z.string().min(1, "Confirm your password."),
    acceptTerms: z.literal(true, { message: "You must accept the terms to continue." }),
  })
  .refine((d) => d.password === d.confirmPassword, passwordsMatch)
  .refine((d) => !d.password.toLowerCase().includes(d.email.split("@")[0]) || d.email.split("@")[0].length < 4, {
    path: ["password"],
    message: "Do not use your email name in your password.",
  });
export type SignupInput = z.input<typeof signupSchema>;

export const passwordLoginSchema = z.object({
  email,
  password: z.string().min(1, "Enter your password.").max(PASSWORD_MAX),
  next: z.string().optional(),
});
export type PasswordLoginInput = z.input<typeof passwordLoginSchema>;

export const emailOtpLoginSchema = z.object({ email, next: z.string().optional() });
export type EmailOtpLoginInput = z.input<typeof emailOtpLoginSchema>;

export const phoneOtpLoginSchema = z.object({ phone, next: z.string().optional() });
export type PhoneOtpLoginInput = z.input<typeof phoneOtpLoginSchema>;

/**
 * Code lengths. Email codes follow the hosted Auth setting "Email OTP length"
 * (8; supabase/config.jsonc auth.email.otp_length must match). SMS codes are 6.
 */
export const EMAIL_OTP_LENGTH = 8;
export const SMS_OTP_LENGTH = 6;
export type OtpChannel = "email" | "phone";
export const otpLength = (channel: OtpChannel) => (channel === "phone" ? SMS_OTP_LENGTH : EMAIL_OTP_LENGTH);

/** Shape check only; the server action checks the exact length for the pending channel. */
export const otpTokenSchema = z.object({
  token: z
    .string()
    .trim()
    .regex(new RegExp(`^\\d{${SMS_OTP_LENGTH},${EMAIL_OTP_LENGTH}}$`), "Enter the code we sent you."),
  next: z.string().optional(),
});
export type OtpTokenInput = z.input<typeof otpTokenSchema>;

export const forgotPasswordSchema = z.object({ email });
export type ForgotPasswordInput = z.input<typeof forgotPasswordSchema>;

export const newPasswordSchema = z
  .object({ password, confirmPassword: z.string().min(1, "Confirm your password.") })
  .refine((d) => d.password === d.confirmPassword, passwordsMatch);
export type NewPasswordInput = z.input<typeof newPasswordSchema>;

export const phoneVerificationSchema = z.object({ phone });
export type PhoneVerificationInput = z.input<typeof phoneVerificationSchema>;

export const requestRoleSchema = z.object({ role: z.enum(SIGNUP_ROLES) });

/**
 * Only allow same-site relative redirects after login (prevents open redirects
 * such as `//evil.com`, `/\evil.com` or `https://evil.com`).
 */
export function safeNextPath(next: string | null | undefined, fallback = "/dashboard"): string {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  if (/[\r\n\t]/.test(next) || next.includes("://")) return fallback;
  return next;
}
