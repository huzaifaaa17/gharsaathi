import { describe, expect, it } from "vitest";
import {
  SIGNUP_ROLES,
  newPasswordSchema,
  otpLength,
  otpTokenSchema,
  password,
  passwordChecks,
  passwordLoginSchema,
  safeNextPath,
  signupSchema,
} from "./schemas";

const valid = {
  displayName: "Ayesha Khan",
  email: "Ayesha@Example.com ",
  phone: "0300 1234567",
  role: "customer",
  password: "Ghar-Sathi-2026",
  confirmPassword: "Ghar-Sathi-2026",
  acceptTerms: true,
};

const errorsFor = (input: unknown) => {
  const r = signupSchema.safeParse(input);
  return r.success ? {} : r.error.flatten().fieldErrors;
};

describe("signupSchema", () => {
  it("accepts and normalises valid input", () => {
    const result = signupSchema.parse(valid);
    expect(result.email).toBe("ayesha@example.com");
    expect(result.phone).toBe("+923001234567");
  });

  it.each(SIGNUP_ROLES)("accepts the self-service role %s", (role) => {
    expect(signupSchema.safeParse({ ...valid, role }).success).toBe(true);
  });

  it.each(["admin", "ADMIN", "superuser", "", "customer,admin"])("rejects role %j", (role) => {
    expect(errorsFor({ ...valid, role }).role).toBeDefined();
  });

  it("rejects an invalid phone", () => {
    expect(errorsFor({ ...valid, phone: "12345" }).phone).toBeDefined();
  });

  it("rejects a one-letter name", () => {
    expect(errorsFor({ ...valid, displayName: "A" }).displayName).toBeDefined();
  });

  it("requires matching passwords", () => {
    expect(errorsFor({ ...valid, confirmPassword: "Ghar-Sathi-2027" }).confirmPassword).toEqual(["Passwords do not match."]);
  });

  it("reports a password mismatch even while other fields are invalid", () => {
    const errors = errorsFor({ ...valid, email: "nope", displayName: "A", confirmPassword: "different" });
    expect(errors.confirmPassword).toEqual(["Passwords do not match."]);
    expect(errors.email).toBeDefined();
  });

  it("asks for the confirmation instead of reporting a mismatch when it is empty", () => {
    expect(errorsFor({ ...valid, confirmPassword: "" }).confirmPassword).toEqual(["Confirm your password."]);
  });

  it("requires accepting the terms", () => {
    expect(errorsFor({ ...valid, acceptTerms: false }).acceptTerms).toBeDefined();
  });

  it("rejects a password containing the email name", () => {
    expect(errorsFor({ ...valid, password: "Ayesha2026x", confirmPassword: "Ayesha2026x" }).password).toBeDefined();
  });
});

describe("password rules", () => {
  it.each([
    ["Short1A", "Use at least 8 characters."],
    ["alllowercase1", "Include an uppercase letter."],
    ["ALLUPPERCASE1", "Include a lowercase letter."],
    ["NoDigitsHere", "Include a number."],
    [" Leading1Space", "Do not start or end with a space."],
    ["Password123", "This password is too common. Choose another."],
    ["Pakistan786", "This password is too common. Choose another."],
  ])("rejects %j", (value, message) => {
    const r = password.safeParse(value);
    expect(r.success).toBe(false);
    expect(r.error?.issues.map((i) => i.message)).toContain(message);
  });

  it("rejects passwords longer than 72 characters (bcrypt limit)", () => {
    expect(password.safeParse(`Aa1${"x".repeat(70)}`).success).toBe(false);
  });

  it("accepts a strong password", () => {
    expect(password.safeParse("Chai-Paratha-42").success).toBe(true);
  });

  it("drives the live checklist", () => {
    expect(passwordChecks("abc")).toEqual({ length: false, lower: true, upper: false, digit: false });
    expect(passwordChecks("Abcdefg1")).toEqual({ length: true, lower: true, upper: true, digit: true });
  });

  it("new password form requires confirmation", () => {
    expect(newPasswordSchema.safeParse({ password: "Chai-Paratha-42", confirmPassword: "x" }).success).toBe(false);
    expect(newPasswordSchema.safeParse({ password: "Chai-Paratha-42", confirmPassword: "Chai-Paratha-42" }).success).toBe(true);
  });
});

describe("login and OTP schemas", () => {
  it("password login needs an email and a non-empty password", () => {
    expect(passwordLoginSchema.safeParse({ email: "a@b.co", password: "" }).success).toBe(false);
    expect(passwordLoginSchema.safeParse({ email: "a@b.co", password: "anything" }).success).toBe(true);
  });

  it("OTP tokens are 6 (SMS) to 8 (email) digits", () => {
    expect(otpTokenSchema.safeParse({ token: "123456" }).success).toBe(true);
    expect(otpTokenSchema.safeParse({ token: "12345678" }).success).toBe(true);
    expect(otpTokenSchema.safeParse({ token: "12345" }).success).toBe(false);
    expect(otpTokenSchema.safeParse({ token: "123456789" }).success).toBe(false);
    expect(otpTokenSchema.safeParse({ token: "1234567a" }).success).toBe(false);
  });

  it("email codes are 8 digits, SMS codes 6", () => {
    expect(otpLength("email")).toBe(8);
    expect(otpLength("phone")).toBe(6);
  });
});

describe("safeNextPath", () => {
  it("allows same-site relative paths", () => {
    expect(safeNextPath("/customer/bookings?tab=1")).toBe("/customer/bookings?tab=1");
  });
  it.each(["//evil.com", "https://evil.com", "/\\evil.com", "/x?u=https://evil.com", "/a\r\nSet-Cookie:x", "evil", "", null, undefined])(
    "blocks open redirect %j",
    (input) => {
      expect(safeNextPath(input)).toBe("/dashboard");
    },
  );
});
