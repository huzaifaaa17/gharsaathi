import { expect, test } from "@playwright/test";

// These tests never create accounts: they stop at client-side validation or at
// server redirects, so they are safe to run against the hosted project.

test.describe("public pages", () => {
  test("home page renders with brand and trust note, without a locale prefix", async ({ page }) => {
    await page.goto("/");
    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Trusted help");
    await expect(page.getByText(/not NADRA or police verification/i).first()).toBeVisible();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("html")).toHaveAttribute("dir", "ltr");
  });

  test("visible /en/ prefix redirects to the clean URL", async ({ page }) => {
    await page.goto("/en/signup");
    await expect(page).toHaveURL(/\/signup$/);
  });
});

test.describe("auth guards", () => {
  for (const path of ["/dashboard", "/onboarding", "/account", "/account/credentials", "/reset-password", "/customer", "/provider", "/admin"]) {
    test(`${path} redirects signed-out users to login`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(path)}`));
    });
  }

  test("verify page without a pending code goes back to login", async ({ page }) => {
    await page.goto("/verify-otp");
    await expect(page).toHaveURL(/\/login/);
  });

  test("a bad confirmation link lands on login with an explanation", async ({ page }) => {
    await page.goto("/auth/confirm?token_hash=bogus&type=email");
    await expect(page).toHaveURL(/\/login\?error=link/);
    await expect(page.getByText(/invalid or has expired/i)).toBeVisible();
  });

  test("a confirmation link with a forbidden type is refused", async ({ page }) => {
    await page.goto("/auth/confirm?token_hash=x&type=admin&next=https://evil.example");
    await expect(page).toHaveURL(/\/login\?error=link/);
  });
});

test.describe("sign-up form validation (client-side, no account created)", () => {
  test("shows field errors for invalid input", async ({ page }) => {
    await page.goto("/signup");
    await page.getByLabel("Full name").fill("A");
    await page.getByLabel("Email address").fill("not-an-email");
    await page.getByLabel("Mobile number").fill("12345");
    await page.getByLabel("Password", { exact: true }).fill("weak");
    await page.getByLabel("Confirm password").fill("different");
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page.getByText(/at least 2 characters/i)).toBeVisible();
    await expect(page.getByText(/valid email/i)).toBeVisible();
    await expect(page.getByText(/Pakistani mobile number/i)).toBeVisible();
    await expect(page.getByText(/do not match/i)).toBeVisible();
    await expect(page).toHaveURL(/\/signup$/);
  });

  test("offers the four self-selectable roles and never admin", async ({ page }) => {
    await page.goto("/signup");
    await expect(page.getByRole("radio")).toHaveCount(4);
    for (const name of ["Hire help at home", "Work as a house helper", "Work as a nurse", "Work as a physiotherapist"]) {
      await expect(page.getByRole("radio", { name })).toBeVisible();
    }
    await expect(page.getByText(/admin/i)).toHaveCount(0);
  });

  test("password field can be shown and hidden", async ({ page }) => {
    await page.goto("/signup");
    const field = page.getByLabel("Password", { exact: true });
    await expect(field).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show password" }).first().click();
    await expect(field).toHaveAttribute("type", "text");
  });
});

test.describe("login and recovery pages", () => {
  test("login offers password and email-code methods and a reset link", async ({ page }) => {
    await page.goto("/login");
    await expect(page.getByRole("button", { name: "Password", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("button", { name: "Email code" })).toHaveAttribute("aria-pressed", "false");
    await page.getByRole("link", { name: "Forgot password?" }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await expect(page.getByRole("button", { name: "Send reset code" })).toBeVisible();
  });

  test("signed-out notice is shown", async ({ page }) => {
    await page.goto("/login?notice=signed-out");
    await expect(page.getByText("You have been logged out.")).toBeVisible();
  });
});
