import type { AuthError } from "@supabase/supabase-js";

export type AuthErrorKey =
  | "generic"
  | "invalidCode"
  | "invalidCredentials"
  | "rateLimited"
  | "weakPassword"
  | "samePassword"
  | "emailInUse"
  | "phoneDisabled"
  | "sessionExpired"
  | "reauthRequired"
  | "accountSuspended";

export type AuthActionResult =
  | { ok: true }
  | { ok: false; error: AuthErrorKey; fieldErrors?: Record<string, string[] | undefined> };

/** Maps Supabase Auth errors to stable keys. Raw server messages never reach the UI. */
export function mapAuthError(error: Pick<AuthError, "code" | "status">): AuthErrorKey {
  switch (error.code) {
    case "over_email_send_rate_limit":
    case "over_sms_send_rate_limit":
    case "over_request_rate_limit":
      return "rateLimited";
    case "otp_expired":
      return "invalidCode";
    case "invalid_credentials":
      return "invalidCredentials";
    case "weak_password":
      return "weakPassword";
    case "same_password":
      return "samePassword";
    case "user_already_exists":
    case "email_exists":
    case "phone_exists":
      return "emailInUse";
    case "phone_provider_disabled":
    case "sms_send_failed":
      return "phoneDisabled";
    case "session_not_found":
    case "session_expired":
    case "refresh_token_not_found":
      return "sessionExpired";
    case "reauthentication_needed":
      return "reauthRequired";
    case "user_banned":
      return "accountSuspended";
  }
  return error.status === 429 ? "rateLimited" : "generic";
}
