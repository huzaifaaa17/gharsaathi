import { beforeEach, describe, expect, it, vi } from "vitest";
import type { EmailCheck } from "./email-domain";

// --- Mocks -------------------------------------------------------------------------
vi.mock("server-only", () => ({}));

const cookieJar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (cookieJar.has(name) ? { name, value: cookieJar.get(name)! } : undefined),
    set: (name: string, value: string) => void cookieJar.set(name, value),
    delete: (name: string) => void cookieJar.delete(name),
  }),
}));

class RedirectError extends Error {
  constructor(public readonly path: string) {
    super(`NEXT_REDIRECT ${path}`);
  }
}
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new RedirectError(path);
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const ok = { data: {}, error: null };
const auth = {
  signUp: vi.fn(),
  signInWithPassword: vi.fn(),
  signInWithOtp: vi.fn(),
  verifyOtp: vi.fn(),
  resend: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
  getClaims: vi.fn(),
  signOut: vi.fn(),
};
const rpc = vi.fn();
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ auth, rpc }) }));

const requireUser = vi.fn(async () => ({ id: "u1", email: "a@b.co", displayName: "A", roles: ["customer"] }));
vi.mock("@/lib/auth/session", () => ({ requireUser: () => requireUser() }));
// The post-login destination is resolved from the database (tested in landing.test.ts).
vi.mock("./landing", async () => {
  const { safeNextPath } = await import("./schemas");
  return { landingPath: async (next?: string | null) => safeNextPath(next) };
});

// The DNS-based email check is tested in email-domain.test.ts; here it passes unless a test says otherwise.
const checkEmailDomain = vi.fn<(email: string) => Promise<EmailCheck>>(async () => ({ ok: true }));
vi.mock("./email-domain", () => ({ checkEmailDomain: (email: string) => checkEmailDomain(email) }));

import * as actions from "./actions";

const PENDING = "gs_pending_otp";
const pending = () => (cookieJar.has(PENDING) ? JSON.parse(cookieJar.get(PENDING)!) : null);
const setPending = (v: object) => cookieJar.set(PENDING, JSON.stringify(v));
const authError = (code: string, status = 400) => ({ data: { user: null, session: null }, error: { code, status, message: code } });

async function redirectOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof RedirectError) return e.path;
    throw e;
  }
  throw new Error("expected a redirect");
}

const signup = {
  displayName: "Ayesha Khan",
  email: "ayesha@example.com",
  phone: "0300 1234567",
  role: "customer" as const,
  password: "Chai-Paratha-42",
  confirmPassword: "Chai-Paratha-42",
  acceptTerms: true as const,
};

beforeEach(() => {
  cookieJar.clear();
  for (const fn of Object.values(auth)) fn.mockReset().mockResolvedValue(ok);
  rpc.mockReset().mockResolvedValue({ data: null, error: null });
  auth.signUp.mockResolvedValue({ data: { user: { id: "new" }, session: null }, error: null });
  auth.getClaims.mockResolvedValue({ data: { claims: { sub: "u1" } }, error: null });
});

// --- Registration --------------------------------------------------------------------
describe("signUpAction", () => {
  it.each(["customer", "house_helper", "nurse", "physiotherapist"] as const)(
    "registers a %s: role goes only into sign-up metadata, code is emailed",
    async (role) => {
      const result = await actions.signUpAction({ ...signup, role });
      expect(result).toEqual({ ok: true });
      expect(auth.signUp).toHaveBeenCalledWith({
        email: "ayesha@example.com",
        password: "Chai-Paratha-42",
        options: {
          emailRedirectTo: "http://localhost:3000/auth/confirm?next=%2Fonboarding",
          data: { display_name: "Ayesha Khan", phone: "+923001234567", signup_role: role },
        },
      });
      expect(pending()).toEqual({ channel: "email", value: "ayesha@example.com", purpose: "signup" });
    },
  );

  it("never sends an admin role to Supabase", async () => {
    const result = await actions.signUpAction({ ...signup, role: "admin" as never });
    expect(result.ok).toBe(false);
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it("ignores extra fields a tampered client adds", async () => {
    await actions.signUpAction({ ...signup, roles: ["admin"], is_admin: true } as never);
    const data = auth.signUp.mock.calls[0][0].options.data;
    expect(Object.keys(data).sort()).toEqual(["display_name", "phone", "signup_role"]);
  });

  it("rejects weak passwords before calling Supabase", async () => {
    const result = await actions.signUpAction({ ...signup, password: "weakpass", confirmPassword: "weakpass" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.fieldErrors?.password).toBeDefined();
    expect(auth.signUp).not.toHaveBeenCalled();
  });

  it("redirects straight to onboarding when email confirmation is off", async () => {
    auth.signUp.mockResolvedValue({ data: { user: { id: "new" }, session: { access_token: "t" } }, error: null });
    expect(await redirectOf(actions.signUpAction(signup))).toBe("/onboarding");
  });

  it("maps Supabase's weak_password to a field error", async () => {
    auth.signUp.mockResolvedValue(authError("weak_password", 422));
    const result = await actions.signUpAction(signup);
    expect(result).toMatchObject({ ok: false, error: "weakPassword", fieldErrors: { password: expect.any(Array) } });
  });

  it("maps an existing account to emailInUse", async () => {
    auth.signUp.mockResolvedValue(authError("user_already_exists", 422));
    expect(await actions.signUpAction(signup)).toEqual({ ok: false, error: "emailInUse" });
  });

  it("reports rate limiting", async () => {
    auth.signUp.mockResolvedValue(authError("over_email_send_rate_limit", 429));
    expect(await actions.signUpAction(signup)).toEqual({ ok: false, error: "rateLimited" });
  });

  it("refuses an email that cannot receive mail before any code is sent", async () => {
    checkEmailDomain.mockResolvedValueOnce({ ok: false, reason: "disposable", message: "Temporary or disposable email addresses are not accepted." });
    const result = await actions.signUpAction({ ...signup, email: "x@mailinator.com" });
    expect(result).toEqual({ ok: false, error: "generic", fieldErrors: { email: ["Temporary or disposable email addresses are not accepted."] } });
    expect(checkEmailDomain).toHaveBeenCalledWith("x@mailinator.com");
    expect(auth.signUp).not.toHaveBeenCalled();
    expect(pending()).toBeNull();
  });
});

// --- Sign in -------------------------------------------------------------------------
describe("signInWithPasswordAction", () => {
  it("signs in and goes to the dashboard router", async () => {
    expect(await redirectOf(actions.signInWithPasswordAction({ email: "A@b.co", password: "x" }))).toBe("/dashboard");
    expect(auth.signInWithPassword).toHaveBeenCalledWith({ email: "a@b.co", password: "x" });
  });

  it("honours a safe next path", async () => {
    expect(await redirectOf(actions.signInWithPasswordAction({ email: "a@b.co", password: "x", next: "/provider" }))).toBe("/provider");
  });

  it("blocks an open redirect in next", async () => {
    expect(await redirectOf(actions.signInWithPasswordAction({ email: "a@b.co", password: "x", next: "//evil.com" }))).toBe(
      "/dashboard",
    );
  });

  it("uses one message for unknown email and wrong password", async () => {
    auth.signInWithPassword.mockResolvedValue(authError("invalid_credentials"));
    expect(await actions.signInWithPasswordAction({ email: "a@b.co", password: "x" })).toEqual({
      ok: false,
      error: "invalidCredentials",
    });
  });

  it("tells a suspended person their account is suspended", async () => {
    auth.signInWithPassword.mockResolvedValue(authError("user_banned"));
    expect(await actions.signInWithPasswordAction({ email: "a@b.co", password: "x" })).toEqual({ ok: false, error: "accountSuspended" });
  });

  it("sends a fresh confirmation code to an unconfirmed account", async () => {
    auth.signInWithPassword.mockResolvedValue(authError("email_not_confirmed"));
    expect(await redirectOf(actions.signInWithPasswordAction({ email: "a@b.co", password: "x" }))).toBe("/verify-otp");
    expect(auth.resend).toHaveBeenCalledWith(expect.objectContaining({ type: "signup", email: "a@b.co" }));
    expect(pending()).toMatchObject({ purpose: "signup" });
  });
});

describe("signInWithEmailCodeAction", () => {
  it("does not create accounts and does not reveal whether the email exists", async () => {
    auth.signInWithOtp.mockResolvedValue(authError("otp_disabled", 422));
    expect(await actions.signInWithEmailCodeAction({ email: "nobody@b.co" })).toEqual({ ok: true });
    expect(auth.signInWithOtp).toHaveBeenCalledWith({ email: "nobody@b.co", options: { shouldCreateUser: false } });
    expect(pending()).toEqual({ channel: "email", value: "nobody@b.co", purpose: "login" });
  });

  it("reports rate limiting", async () => {
    auth.signInWithOtp.mockResolvedValue(authError("over_email_send_rate_limit", 429));
    expect(await actions.signInWithEmailCodeAction({ email: "a@b.co" })).toEqual({ ok: false, error: "rateLimited" });
  });
});

describe("signInWithPhoneCodeAction", () => {
  it("is refused on the server while SMS is not configured", async () => {
    expect(await actions.signInWithPhoneCodeAction({ phone: "0300 1234567" })).toEqual({ ok: false, error: "phoneDisabled" });
    expect(auth.signInWithOtp).not.toHaveBeenCalled();
  });

  it("sends an SMS code when enabled", async () => {
    vi.stubEnv("NEXT_PUBLIC_PHONE_AUTH_ENABLED", "true");
    vi.resetModules();
    const fresh = await import("./actions");
    expect(await fresh.signInWithPhoneCodeAction({ phone: "0300 1234567" })).toEqual({ ok: true });
    expect(auth.signInWithOtp).toHaveBeenCalledWith({ phone: "+923001234567", options: { shouldCreateUser: false } });
    expect(pending()).toEqual({ channel: "phone", value: "+923001234567", purpose: "login" });
    vi.unstubAllEnvs();
  });
});

// --- Codes ---------------------------------------------------------------------------
describe("verifyOtpAction", () => {
  it("needs a pending code", async () => {
    expect(await actions.verifyOtpAction({ token: "123456" })).toEqual({ ok: false, error: "sessionExpired" });
  });

  it("ignores a forged pending cookie", async () => {
    cookieJar.set(PENDING, JSON.stringify({ channel: "carrier-pigeon", value: "x", purpose: "admin" }));
    expect(await actions.verifyOtpAction({ token: "123456" })).toEqual({ ok: false, error: "sessionExpired" });
  });

  it("confirms a sign-up and starts onboarding", async () => {
    setPending({ channel: "email", value: "a@b.co", purpose: "signup" });
    expect(await redirectOf(actions.verifyOtpAction({ token: "12345678", next: "/admin" }))).toBe("/onboarding");
    expect(auth.verifyOtp).toHaveBeenCalledWith({ email: "a@b.co", token: "12345678", type: "email" });
    expect(pending()).toBeNull();
  });

  it("logs in with an email code and follows next", async () => {
    setPending({ channel: "email", value: "a@b.co", purpose: "login" });
    expect(await redirectOf(actions.verifyOtpAction({ token: "12345678", next: "/customer" }))).toBe("/customer");
  });

  it("verifies a recovery code and goes to set a new password", async () => {
    setPending({ channel: "email", value: "a@b.co", purpose: "recovery" });
    expect(await redirectOf(actions.verifyOtpAction({ token: "12345678" }))).toBe("/reset-password");
    expect(auth.verifyOtp).toHaveBeenCalledWith({ email: "a@b.co", token: "12345678", type: "recovery" });
  });

  it("verifies SMS codes as type sms", async () => {
    setPending({ channel: "phone", value: "+923001234567", purpose: "login" });
    await redirectOf(actions.verifyOtpAction({ token: "123456" }));
    expect(auth.verifyOtp).toHaveBeenCalledWith({ phone: "+923001234567", token: "123456", type: "sms" });
  });

  it("keeps the pending code after a wrong attempt", async () => {
    setPending({ channel: "email", value: "a@b.co", purpose: "login" });
    auth.verifyOtp.mockResolvedValue(authError("otp_expired", 403));
    expect(await actions.verifyOtpAction({ token: "00000000" })).toEqual({ ok: false, error: "invalidCode" });
    expect(pending()).not.toBeNull();
  });

  it("rejects a code of the wrong length for the channel", async () => {
    setPending({ channel: "email", value: "a@b.co", purpose: "login" });
    expect(await actions.verifyOtpAction({ token: "123456" })).toEqual({ ok: false, error: "invalidCode" });
    setPending({ channel: "phone", value: "+923001234567", purpose: "login" });
    expect(await actions.verifyOtpAction({ token: "12345678" })).toEqual({ ok: false, error: "invalidCode" });
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });

  it("rejects malformed codes without calling Supabase", async () => {
    setPending({ channel: "email", value: "a@b.co", purpose: "login" });
    expect((await actions.verifyOtpAction({ token: "12ab56" })).ok).toBe(false);
    expect(auth.verifyOtp).not.toHaveBeenCalled();
  });
});

describe("resendCodeAction", () => {
  it("re-sends a sign-up confirmation", async () => {
    setPending({ channel: "email", value: "a@b.co", purpose: "signup" });
    expect(await actions.resendCodeAction()).toEqual({ ok: true });
    expect(auth.resend).toHaveBeenCalledWith(expect.objectContaining({ type: "signup", email: "a@b.co" }));
  });

  it("re-sends a recovery code", async () => {
    setPending({ channel: "email", value: "a@b.co", purpose: "recovery" });
    await actions.resendCodeAction();
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith("a@b.co", expect.anything());
  });

  it("re-sends a login code without creating users", async () => {
    setPending({ channel: "email", value: "a@b.co", purpose: "login" });
    await actions.resendCodeAction();
    expect(auth.signInWithOtp).toHaveBeenCalledWith({ email: "a@b.co", options: { shouldCreateUser: false } });
  });
});

// --- Recovery ------------------------------------------------------------------------
describe("password recovery", () => {
  it("always reports success (no account enumeration) and links back to the app", async () => {
    auth.resetPasswordForEmail.mockResolvedValue(authError("user_not_found", 404));
    expect(await actions.requestPasswordResetAction({ email: "ghost@b.co" })).toEqual({ ok: true });
    expect(auth.resetPasswordForEmail).toHaveBeenCalledWith("ghost@b.co", {
      redirectTo: "http://localhost:3000/auth/confirm?next=%2Freset-password",
    });
    expect(pending()).toEqual({ channel: "email", value: "ghost@b.co", purpose: "recovery" });
  });

  it("refuses to update a password without a session", async () => {
    auth.getClaims.mockResolvedValue({ data: null, error: null });
    expect(await actions.updatePasswordAction({ password: "Chai-Paratha-42", confirmPassword: "Chai-Paratha-42" })).toEqual({
      ok: false,
      error: "sessionExpired",
    });
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("validates the new password", async () => {
    const result = await actions.updatePasswordAction({ password: "short", confirmPassword: "short" });
    expect(result.ok).toBe(false);
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("rejects reusing the same password", async () => {
    auth.updateUser.mockResolvedValue(authError("same_password", 422));
    const result = await actions.updatePasswordAction({ password: "Chai-Paratha-42", confirmPassword: "Chai-Paratha-42" });
    expect(result).toMatchObject({ ok: false, error: "samePassword" });
  });

  it("updates the password and signs out other devices", async () => {
    const path = await redirectOf(actions.updatePasswordAction({ password: "Chai-Paratha-42", confirmPassword: "Chai-Paratha-42" }));
    expect(auth.updateUser).toHaveBeenCalledWith({ password: "Chai-Paratha-42" });
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "others" });
    expect(path).toBe("/dashboard?notice=password-updated");
  });
});

// --- Session & roles -------------------------------------------------------------------
describe("signOutAction", () => {
  it("ends this session, clears pending codes and returns to login", async () => {
    setPending({ channel: "email", value: "a@b.co", purpose: "login" });
    expect(await redirectOf(actions.signOutAction())).toBe("/login?notice=signed-out");
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(pending()).toBeNull();
  });
});

describe("requestRoleAction", () => {
  it("refuses admin without touching the database", async () => {
    expect(await actions.requestRoleAction({ role: "admin" })).toEqual({ ok: false, error: "generic" });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("adds a provider role through the database function and restarts onboarding", async () => {
    expect(await redirectOf(actions.requestRoleAction({ role: "nurse" }))).toBe("/onboarding");
    expect(rpc).toHaveBeenCalledWith("request_role", { p_role: "nurse" });
  });

  it("requires a signed-in user", async () => {
    requireUser.mockImplementationOnce(async () => {
      throw new RedirectError("/login");
    });
    expect(await redirectOf(actions.requestRoleAction({ role: "nurse" }))).toBe("/login");
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("removeRoleAction", () => {
  it("refuses admin and unknown roles without touching the database", async () => {
    expect(await actions.removeRoleAction("admin")).toEqual({ ok: false, error: "Choose a valid role." });
    expect(await actions.removeRoleAction("superuser")).toEqual({ ok: false, error: "Choose a valid role." });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("removes the role through the database function", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null });
    expect(await actions.removeRoleAction("house_helper")).toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("remove_my_role", { p_role: "house_helper" });
  });

  it("shows the database's reason when unfinished work blocks it", async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "55000", message: "Finish or cancel your pending and confirmed bookings for this work first." },
    });
    expect(await actions.removeRoleAction("house_helper")).toEqual({
      ok: false,
      error: "Finish or cancel your pending and confirmed bookings for this work first.",
    });
  });

  it("requires a signed-in user", async () => {
    requireUser.mockImplementationOnce(async () => {
      throw new RedirectError("/login");
    });
    expect(await redirectOf(actions.removeRoleAction("customer"))).toBe("/login");
    expect(rpc).not.toHaveBeenCalled();
  });
});
