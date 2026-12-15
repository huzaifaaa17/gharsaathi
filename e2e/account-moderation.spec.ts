import { expect, test, type APIRequestContext, type Browser, type Page } from "@playwright/test";

/**
 * Admin moderation of accounts: timed suspension (with the login blocked and a
 * "Suspended account" label for other people), reinstatement and admin
 * deletion. Also the sign-up email check. Each run creates fresh throwaway
 * accounts through the LOCAL Supabase Auth API (codes from Mailpit), so seed
 * accounts are only used to look, never changed. Local stack only:
 *   E2E_SEED_USERS=1 npx playwright test e2e/account-moderation.spec.ts --workers=1
 */
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
// The public (publishable) key of the local development stack.
const PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";
const MAILPIT_URL = "http://127.0.0.1:54324";
const SEED_PASSWORD = "GharSaathi-dev-2026!";
const PASSWORD = "Moderated-Tester-2026!";
const HELPER = "b0000000-0000-4000-8000-000000000001";
const headers = { apikey: PUBLISHABLE_KEY, "Content-Type": "application/json" };

test.skip(!process.env.E2E_SEED_USERS, "Set E2E_SEED_USERS=1 to run against the local Supabase stack.");

/** A confirmed throwaway customer who has messaged the seed house helper. */
async function customerWhoMessagedHelper(request: APIRequestContext, email: string, name: string): Promise<string> {
  const signup = await request.post(`${SUPABASE_URL}/auth/v1/signup`, {
    headers,
    data: { email, password: PASSWORD, data: { display_name: name, signup_role: "customer" } },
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
  const session = await verify.json();
  const auth = { ...headers, Authorization: `Bearer ${session.access_token}` };
  const conv = await request.post(`${SUPABASE_URL}/rest/v1/rpc/start_conversation`, { headers: auth, data: { p_other_user_id: HELPER } });
  expect(conv.ok(), await conv.text()).toBe(true);
  const conversationId = (await conv.json()) as string;
  const sent = await request.post(`${SUPABASE_URL}/rest/v1/rpc/send_message`, {
    headers: auth,
    data: { p_conversation_id: conversationId, p_body: "Hello, are you free next week?" },
  });
  expect(sent.ok(), await sent.text()).toBe(true);
  return session.user.id as string;
}

const passwordLogin = (request: APIRequestContext, email: string) =>
  request.post(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, { headers, data: { email, password: PASSWORD } });

async function signIn(page: Page, email: string, password = SEED_PASSWORD) {
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email address").fill(email);
  await page.locator("#password").first().fill(password);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
}

async function asUser(browser: Browser, email: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  await signIn(page, email);
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  return { page, close: () => context.close() };
}

/** The seed helper's conversation list shows `name` with `label`. */
async function helperSees(browser: Browser, name: string, label: string) {
  const helper = await asUser(browser, "helper@gharsaathi.test");
  await helper.page.goto("/messages");
  const row = helper.page.getByRole("link").filter({ hasText: name }).first();
  await expect(row.getByText(label, { exact: true })).toBeVisible();
  await helper.close();
}

const card = (page: Page, title: string) => page.locator('[data-slot="card"]').filter({ has: page.getByText(title, { exact: true }) });

test("admin suspends an account for a day; it cannot log in, others see it, and reinstating restores it", async ({ page, request, browser }, testInfo) => {
  test.setTimeout(180_000);
  const stamp = `${testInfo.project.name}-${Date.now().toString(36)}`;
  const email = `suspend-${stamp}@gharsaathi.test`;
  const name = `Suspend Tester ${stamp}`;
  const userId = await customerWhoMessagedHelper(request, email, name);

  await signIn(page, "admin@gharsaathi.test");
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await page.goto(`/admin/users/${userId}`);
  await page.waitForLoadState("networkidle");
  const suspension = card(page, "Suspension");
  await suspension.getByLabel("How long").selectOption("1d");
  await suspension.getByLabel("Reason").fill("E2E test: abusive messages");
  await suspension.getByRole("button", { name: "Suspend account" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Suspend account" }).click();
  await expect(page.getByText("Account suspended.")).toBeVisible();
  await expect(card(page, "Suspended").getByText(/until .*E2E test: abusive messages/)).toBeVisible();

  // The login is refused with a clear message.
  const login = await passwordLogin(request, email);
  expect(login.ok()).toBe(false);
  expect((await login.json()).error_code).toBe("user_banned");
  const blocked = await browser.newContext();
  const blockedPage = await blocked.newPage();
  await signIn(blockedPage, email, PASSWORD);
  await expect(blockedPage.getByText(/This account is suspended/)).toBeVisible();
  await expect(blockedPage).toHaveURL(/\/login/);
  await blocked.close();

  // Other people see the status, never the reason.
  await helperSees(browser, name, "Suspended account");

  // Reinstating lifts the login ban straight away.
  await page.goto(`/admin/users/${userId}`);
  await page.waitForLoadState("networkidle");
  await card(page, "Suspended").getByLabel("Reason").fill("E2E test: appeal accepted");
  await card(page, "Suspended").getByRole("button", { name: "Reinstate account now" }).click();
  await expect(page.getByText("Account reinstated.")).toBeVisible();
  expect((await passwordLogin(request, email)).ok()).toBe(true);

  await page.goto(`/admin/audit?target=${userId}`);
  await expect(page.getByText("user.suspend", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("user.reinstate", { exact: true }).first()).toBeVisible();
});

test("admin deletes an account after typing its name", async ({ page, request, browser }, testInfo) => {
  test.setTimeout(180_000);
  const stamp = `${testInfo.project.name}-${Date.now().toString(36)}`;
  const email = `remove-${stamp}@gharsaathi.test`;
  const name = `Remove Tester ${stamp}`;
  const userId = await customerWhoMessagedHelper(request, email, name);

  await signIn(page, "admin@gharsaathi.test");
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await page.goto(`/admin/users/${userId}`);
  await page.waitForLoadState("networkidle");
  const section = card(page, "Delete account");
  await section.getByText("Delete this account permanently").click();

  // A wrong name is refused by the database; nothing is deleted.
  await section.getByLabel(/Type ".*" to confirm/).fill("Someone else");
  await section.getByLabel("Reason").fill("E2E test: fake profile");
  await section.getByRole("button", { name: "Delete account" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete account" }).click();
  await expect(section.getByText("Type the account name exactly to confirm")).toBeVisible();
  expect((await passwordLogin(request, email)).ok()).toBe(true);

  await section.getByLabel(/Type ".*" to confirm/).fill(name);
  await section.getByRole("button", { name: "Delete account" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete account" }).click();
  await expect(page.getByText("Account deleted.")).toBeVisible();
  await expect(page.getByText(/This account was deleted on/)).toBeVisible();

  // The login is closed and the other person sees a deleted account.
  expect((await passwordLogin(request, email)).ok()).toBe(false);
  await helperSees(browser, "Deleted user", "Deleted account");

  await page.goto(`/admin/audit?target=${userId}`);
  await expect(page.getByText("user.delete", { exact: true }).first()).toBeVisible();
});

test("sign-up refuses disposable and misspelt email addresses", async ({ page }) => {
  await page.goto("/signup");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Full name").fill("Spam Tester");
  await page.getByLabel("Mobile number").fill("0300 1234567");
  await page.locator("#password").fill(PASSWORD);
  await page.locator("#confirmPassword").fill(PASSWORD);
  await page.getByRole("checkbox", { name: /I agree to the terms/ }).click();

  await page.getByLabel("Email address").fill("someone@mailinator.com");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Temporary or disposable email addresses are not accepted. Use your personal email.")).toBeVisible();
  await expect(page).toHaveURL(/\/signup/);

  await page.getByLabel("Email address").fill("someone@gmial.com");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByText("Did you mean someone@gmail.com?")).toBeVisible();
  await expect(page).toHaveURL(/\/signup/);
});
