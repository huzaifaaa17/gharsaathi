import "server-only";
import { cookies } from "next/headers";

/**
 * Holds "who is entering a code, and why" between sending an OTP and verifying
 * it, so the email/phone never appears in the URL. httpOnly: the browser's JS
 * cannot read or forge it; the value is re-validated before use.
 */
const PENDING_OTP_COOKIE = "gs_pending_otp";

export type OtpChannel = "email" | "phone";
export type OtpPurpose = "signup" | "login" | "recovery";
export type PendingOtp = { channel: OtpChannel; value: string; purpose: OtpPurpose };

const CHANNELS: readonly OtpChannel[] = ["email", "phone"];
const PURPOSES: readonly OtpPurpose[] = ["signup", "login", "recovery"];

export async function rememberPendingOtp(pending: PendingOtp) {
  (await cookies()).set(PENDING_OTP_COOKIE, JSON.stringify(pending), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 60 * 60, // matches the OTP lifetime
  });
}

export async function getPendingOtp(): Promise<PendingOtp | null> {
  const raw = (await cookies()).get(PENDING_OTP_COOKIE)?.value;
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<PendingOtp>;
    if (
      typeof v.value === "string" &&
      v.value.length > 0 &&
      v.value.length <= 254 &&
      CHANNELS.includes(v.channel as OtpChannel) &&
      PURPOSES.includes(v.purpose as OtpPurpose)
    ) {
      return { channel: v.channel as OtpChannel, value: v.value, purpose: v.purpose as OtpPurpose };
    }
  } catch {
    // fall through: a malformed cookie is treated as absent
  }
  return null;
}

export async function clearPendingOtp() {
  (await cookies()).delete(PENDING_OTP_COOKIE);
}
