"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import type { AuthError } from "@supabase/supabase-js";
import { mapAuthError, type AuthActionResult, type AuthErrorKey } from "./errors";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth/session";
import { dbFailure, failure, type ActionResult } from "@/lib/action-result";
import { PHONE_AUTH_ENABLED, authConfirmUrl } from "./config";
import { clearPendingOtp, getPendingOtp, rememberPendingOtp } from "./pending-otp";
import { landingPath } from "./landing";
import { checkEmailDomain } from "./email-domain";
import {
  emailOtpLoginSchema,
  forgotPasswordSchema,
  newPasswordSchema,
  otpLength,
  otpTokenSchema,
  passwordLoginSchema,
  phoneOtpLoginSchema,
  phoneVerificationSchema,
  requestRoleSchema,
  signupSchema,
  type EmailOtpLoginInput,
  type ForgotPasswordInput,
  type NewPasswordInput,
  type OtpTokenInput,
  type PasswordLoginInput,
  type PhoneOtpLoginInput,
  type PhoneVerificationInput,
  type SignupInput,
} from "./schemas";

const fail = (error: AuthErrorKey, fieldErrors?: Record<string, string[] | undefined>): AuthActionResult => ({
  ok: false,
  error,
  ...(fieldErrors ? { fieldErrors } : {}),
});

// ---------------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------------

/**
 * Email + password registration. The chosen role travels only as sign-up
 * metadata; the database trigger (private.handle_new_user) maps it to
 * customer / house_helper / nurse / physiotherapist and turns anything else —
 * including "admin" — into customer. The trigger also creates the profile,
 * the private record and the role-specific profile row.
 */
export async function signUpAction(input: SignupInput): Promise<AuthActionResult> {
  const parsed = signupSchema.safeParse(input);
  if (!parsed.success) return fail("generic", parsed.error.flatten().fieldErrors);
  const { email, password, displayName, phone, role } = parsed.data;

  // Refuse typos, disposable inboxes and domains that cannot receive mail
  // before a code is sent. The code itself still proves the mailbox is theirs.
  const emailCheck = await checkEmailDomain(email);
  if (!emailCheck.ok) return fail("generic", { email: [emailCheck.message] });

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email,
    password,
    options: {
      emailRedirectTo: authConfirmUrl("/onboarding"),
      data: { display_name: displayName, phone, signup_role: role },
    },
  });
  if (error) {
    const key = mapAuthError(error);
    if (key === "weakPassword") return fail(key, { password: ["Choose a stronger password."] });
    return fail(key);
  }

  // Email confirmation disabled: the user is signed in already.
  if (data.session) redirect("/onboarding");

  // Confirmation required: an 8-digit code (and a link) was emailed. For an
  // email that is already registered Supabase sends nothing and returns no
  // error, so this response does not reveal which emails exist.
  await rememberPendingOtp({ channel: "email", value: email, purpose: "signup" });
  return { ok: true };
}

// ---------------------------------------------------------------------------------
// Sign in
// ---------------------------------------------------------------------------------

export async function signInWithPasswordAction(input: PasswordLoginInput): Promise<AuthActionResult> {
  const parsed = passwordLoginSchema.safeParse(input);
  if (!parsed.success) return fail("generic", parsed.error.flatten().fieldErrors);
  const { email, password, next } = parsed.data;

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    if (error.code === "email_not_confirmed") {
      // The password was correct but the email is unconfirmed: send a fresh code.
      await supabase.auth.resend({ type: "signup", email, options: { emailRedirectTo: authConfirmUrl("/onboarding") } });
      await rememberPendingOtp({ channel: "email", value: email, purpose: "signup" });
      redirect("/verify-otp");
    }
    const key = mapAuthError(error);
    // Same message for "no such user" and "wrong password".
    return fail(key === "rateLimited" || key === "accountSuspended" ? key : "invalidCredentials");
  }
  redirect(await landingPath(next));
}

/** Passwordless email code. Always reports success so it does not reveal which emails exist. */
export async function signInWithEmailCodeAction(input: EmailOtpLoginInput): Promise<AuthActionResult> {
  const parsed = emailOtpLoginSchema.safeParse(input);
  if (!parsed.success) return fail("generic", parsed.error.flatten().fieldErrors);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({ email: parsed.data.email, options: { shouldCreateUser: false } });
  if (error && mapAuthError(error) === "rateLimited") return fail("rateLimited");
  await rememberPendingOtp({ channel: "email", value: parsed.data.email, purpose: "login" });
  return { ok: true };
}

/** SMS code to a phone number already confirmed on an account. Requires an SMS provider. */
export async function signInWithPhoneCodeAction(input: PhoneOtpLoginInput): Promise<AuthActionResult> {
  if (!PHONE_AUTH_ENABLED) return fail("phoneDisabled");
  const parsed = phoneOtpLoginSchema.safeParse(input);
  if (!parsed.success) return fail("generic", parsed.error.flatten().fieldErrors);

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({ phone: parsed.data.phone, options: { shouldCreateUser: false } });
  if (error) {
    const key = mapAuthError(error);
    if (key === "rateLimited" || key === "phoneDisabled") return fail(key);
  }
  await rememberPendingOtp({ channel: "phone", value: parsed.data.phone, purpose: "login" });
  return { ok: true };
}

/** Verifies the emailed (8-digit) or SMS (6-digit) code for whatever is pending (sign-up, login or recovery). */
export async function verifyOtpAction(input: OtpTokenInput): Promise<AuthActionResult> {
  const pending = await getPendingOtp();
  if (!pending) return fail("sessionExpired");
  const parsed = otpTokenSchema.safeParse(input);
  if (!parsed.success) return fail("invalidCode", parsed.error.flatten().fieldErrors);
  const { token, next } = parsed.data;
  if (token.length !== otpLength(pending.channel)) return fail("invalidCode");

  const supabase = await createClient();
  const { error } =
    pending.channel === "phone"
      ? await supabase.auth.verifyOtp({ phone: pending.value, token, type: "sms" })
      : await supabase.auth.verifyOtp({
          email: pending.value,
          token,
          type: pending.purpose === "recovery" ? "recovery" : "email",
        });
  if (error) {
    const key = mapAuthError(error);
    return fail(key === "rateLimited" ? key : "invalidCode");
  }

  await clearPendingOtp();
  if (pending.purpose === "recovery") redirect("/reset-password");
  if (pending.purpose === "signup") redirect("/onboarding");
  redirect(await landingPath(next));
}

export async function resendCodeAction(): Promise<AuthActionResult> {
  const pending = await getPendingOtp();
  if (!pending) return fail("sessionExpired");
  const supabase = await createClient();

  let error: AuthError | null = null;
  if (pending.channel === "phone") {
    if (!PHONE_AUTH_ENABLED) return fail("phoneDisabled");
    ({ error } = await supabase.auth.signInWithOtp({ phone: pending.value, options: { shouldCreateUser: false } }));
  } else if (pending.purpose === "signup") {
    ({ error } = await supabase.auth.resend({
      type: "signup",
      email: pending.value,
      options: { emailRedirectTo: authConfirmUrl("/onboarding") },
    }));
  } else if (pending.purpose === "recovery") {
    ({ error } = await supabase.auth.resetPasswordForEmail(pending.value, { redirectTo: authConfirmUrl("/reset-password") }));
  } else {
    ({ error } = await supabase.auth.signInWithOtp({ email: pending.value, options: { shouldCreateUser: false } }));
  }
  if (error && mapAuthError(error) === "rateLimited") return fail("rateLimited");
  return { ok: true };
}

// ---------------------------------------------------------------------------------
// Password recovery
// ---------------------------------------------------------------------------------

/** Emails a recovery code and link. Always succeeds (no account enumeration) unless rate limited. */
export async function requestPasswordResetAction(input: ForgotPasswordInput): Promise<AuthActionResult> {
  const parsed = forgotPasswordSchema.safeParse(input);
  if (!parsed.success) return fail("generic", parsed.error.flatten().fieldErrors);

  const supabase = await createClient();
  const { error } = await supabase.auth.resetPasswordForEmail(parsed.data.email, {
    redirectTo: authConfirmUrl("/reset-password"),
  });
  if (error && mapAuthError(error) === "rateLimited") return fail("rateLimited");
  await rememberPendingOtp({ channel: "email", value: parsed.data.email, purpose: "recovery" });
  return { ok: true };
}

/**
 * Sets a new password for the signed-in user (after a recovery code/link, or
 * from account settings). Other devices are signed out afterwards.
 */
export async function updatePasswordAction(input: NewPasswordInput): Promise<AuthActionResult> {
  const parsed = newPasswordSchema.safeParse(input);
  if (!parsed.success) return fail("generic", parsed.error.flatten().fieldErrors);

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return fail("sessionExpired");

  const { error } = await supabase.auth.updateUser({ password: parsed.data.password });
  if (error) {
    const key = mapAuthError(error);
    if (key === "samePassword") return fail(key, { password: ["Choose a password you have not used here before."] });
    if (key === "weakPassword") return fail(key, { password: ["Choose a stronger password."] });
    return fail(key);
  }
  await supabase.auth.signOut({ scope: "others" });
  redirect("/dashboard?notice=password-updated");
}

// ---------------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------------

export async function signOutAction(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "local" });
  await clearPendingOtp();
  redirect("/login?notice=signed-out");
}

// ---------------------------------------------------------------------------------
// Account: phone verification and extra roles
// ---------------------------------------------------------------------------------

/** Sends an SMS code to confirm a phone number on the signed-in account. */
export async function startPhoneVerificationAction(input: PhoneVerificationInput): Promise<AuthActionResult> {
  if (!PHONE_AUTH_ENABLED) return fail("phoneDisabled");
  await requireUser();
  const parsed = phoneVerificationSchema.safeParse(input);
  if (!parsed.success) return fail("generic", parsed.error.flatten().fieldErrors);

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ phone: parsed.data.phone });
  if (error) return fail(mapAuthError(error));
  return { ok: true };
}

/** Confirms the SMS code. A DB trigger then marks user_private.phone_verified_at. */
export async function confirmPhoneVerificationAction(input: PhoneVerificationInput & OtpTokenInput): Promise<AuthActionResult> {
  if (!PHONE_AUTH_ENABLED) return fail("phoneDisabled");
  await requireUser();
  const parsed = phoneVerificationSchema.merge(otpTokenSchema).safeParse(input);
  if (!parsed.success) return fail("invalidCode", parsed.error.flatten().fieldErrors);
  if (parsed.data.token.length !== otpLength("phone")) return fail("invalidCode");

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ phone: parsed.data.phone, token: parsed.data.token, type: "phone_change" });
  if (error) {
    const key = mapAuthError(error);
    return fail(key === "rateLimited" ? key : "invalidCode");
  }
  revalidatePath("/account");
  return { ok: true };
}

/**
 * Removes one of the user's own roles (e.g. a customer who no longer works as a
 * house helper). The database refuses the admin role, the last remaining role
 * and roles with unfinished work, and keeps all past activity for others.
 */
export async function removeRoleAction(role: string): Promise<ActionResult> {
  await requireUser();
  const parsed = requestRoleSchema.safeParse({ role });
  if (!parsed.success) return failure("Choose a valid role.");

  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_my_role", { p_role: parsed.data.role });
  if (error) return dbFailure(error);
  revalidatePath("/", "layout");
  return { ok: true };
}

/**
 * Adds another self-service role (e.g. a customer who also wants to work as a
 * house helper). The database function refuses "admin" regardless of input,
 * and new healthcare roles must still pass credential onboarding.
 */
export async function requestRoleAction(input: { role: string }): Promise<AuthActionResult> {
  await requireUser();
  const parsed = requestRoleSchema.safeParse(input);
  if (!parsed.success) return fail("generic");

  const supabase = await createClient();
  const { error } = await supabase.rpc("request_role", { p_role: parsed.data.role });
  if (error) return fail("generic");
  revalidatePath("/", "layout");
  redirect("/onboarding");
}
