import { expect, test, type APIRequestContext } from "@playwright/test";

/**
 * A user deletes their own account. Each run signs up a fresh throwaway
 * account through the LOCAL Supabase Auth API and confirms it with the code
 * from Mailpit, so no shared seed account is touched. Local stack only:
 *   E2E_SEED_USERS=1 npx playwright test e2e/account-deletion.spec.ts --workers=1
 */
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
// The public (publishable) key of the local development stack.
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";
const MAILPIT_URL = "http://127.0.0.1:54324";
const PASSWORD = "Leaving-Tester-2026!";

test.skip(!process.env.E2E_SEED_USERS, "Set E2E_SEED_USERS=1 to run against the local Supabase stack.");

async function signUpConfirmed(request: APIRequestContext, email: string) {
  const headers = { apikey: PUBLISHABLE_KEY, "Content-Type": "application/json" };
  const signup = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers,
    data: { email, password: PASSWORD, data: { display_name: "Leaving Tester", signup_role: "customer" } },
  });
  expect(signup.ok(), await signup.text()).toBe(true);

  let code: string | undefined;
  await expect
    .poll(
      async () => {
        const search = await request.get(`${MAILPIT_URL}/api/v1/search`, { params: { query: `to:"${email}"` } });
        const id = (await search.json()).messages?.[0]?.ID as string | undefined;
        if (!id) return undefined;
        const message = await (await request.get(`${MAILPIT_URL}/api/v1/message/${id}`)).json();
        code = /\b(\d{6,8})\b/.exec(String(message.Text ?? ""))?.[1];
        return code;
      },
      { timeout: 20_000 },
    )
    .toMatch(/^\d{6,8}$/);

  const verify = await request.post(`${SUPABASE_URL}/auth/v1/verify`, { headers, data: { type: "signup", email, token: code } });
  expect(verify.ok(), await verify.text()).toBe(true);
  return headers;
}

test("a user deletes their own account and can no longer log in", async ({ page, request }, testInfo) => {
  test.setTimeout(120_000);
  const email = `leaver-${testInfo.project.name}-${Date.now().toString(36)}@gharsaathi.test`;
  const headers = await signUpConfirmed(request, email);

  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email address").fill(email);
  await page.locator("#password").first().fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));

  await page.goto("/account");
  await expect(page.getByText("Delete account", { exact: true })).toBeVisible();
  await expect(page.getByText("Kept for the other people involved", { exact: false })).toBeVisible();

  // The exact word is required.
  await page.getByLabel("Type DELETE to confirm").fill("delete");
  await page.getByRole("button", { name: "Delete my account", exact: true }).click();
  await expect(page.getByText("Type DELETE in capital letters to confirm.")).toBeVisible();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);

  // Cancelling the final dialog keeps the account.
  await page.getByLabel("Type DELETE to confirm").fill("DELETE");
  await page.getByRole("button", { name: "Delete my account", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "No, go back" }).click();
  await expect(page).toHaveURL(/\/account$/);

  await page.getByRole("button", { name: "Delete my account", exact: true }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Yes, delete my account" }).click();
  await page.waitForURL(/\/login\?notice=account-deleted/);
  await expect(page.getByText("Your account has been deleted.", { exact: false })).toBeVisible();

  // Signed out, and the old password no longer works.
  await page.goto("/account");
  await expect(page).toHaveURL(/\/login/);
  const login = await request.post(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { headers, data: { email, password: PASSWORD } });
  expect(login.ok()).toBe(false);

  // The same email can register again as a new person.
  const again = await request.post(`${SUPABASE_URL}/auth/v1/signup`, { headers, data: { email, password: PASSWORD } });
  expect(again.ok(), await again.text()).toBe(true);
});
