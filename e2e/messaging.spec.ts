import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * Two people chatting in separate browsers: live delivery, read receipts,
 * unread badges, attachments, persistence across reloads, CNIC guards and
 * outsider access. Needs the LOCAL seeded database (opt-in like dashboards):
 *   E2E_SEED_USERS=1 npx playwright test e2e/messaging.spec.ts --project=desktop
 */
test.skip(!process.env.E2E_SEED_USERS, "Set E2E_SEED_USERS=1 to run against the local seeded database.");

const PASSWORD = "GharSaathi-dev-2026!";
const NURSE_ID = "b0000000-0000-4000-8000-000000000002";
// 1×1 transparent PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

async function signedInPage(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 500) problems.push(`HTTP ${r.status()} ${r.url()}`);
  });
  (page as Page & { problems: string[] }).problems = problems;
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email address").fill(email);
  await page.locator("#password").first().fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  return page;
}

const problemsOf = (p: Page) => (p as Page & { problems: string[] }).problems;

test("customer and nurse chat in real time with receipts and attachments", async ({ browser }) => {
  test.setTimeout(180_000);
  const customer = await signedInPage(browser, "customer@gharsaathi.test");
  const nurse = await signedInPage(browser, "nurse@gharsaathi.test");

  // Customer opens a conversation from the nurse's public profile.
  await customer.goto(`/providers/${NURSE_ID}`);
  await customer.getByRole("button", { name: /^Message/ }).first().click();
  await customer.waitForURL(/\/messages\/[0-9a-f-]{36}$/);
  const conversationUrl = new URL(customer.url()).pathname;

  const stamp = Date.now().toString(36);
  const hello = `Assalam o Alaikum, can you visit on Monday? (${stamp})`;
  await customer.getByLabel("Message", { exact: true }).fill(hello);
  await customer.getByRole("button", { name: "Send" }).click();
  await expect(customer.getByRole("log").getByText(hello)).toBeVisible();
  await expect(customer.getByRole("log").getByText("Sent", { exact: true })).toBeVisible();

  // Nurse: unread badge in the header and in the conversation list.
  await nurse.goto("/messages");
  await expect(nurse.getByRole("link", { name: /Messages\s*\d+\s*unread/ })).toBeVisible();
  await expect(nurse.locator(`a[href$="${conversationUrl}"]`)).toContainText(hello);
  await nurse.locator(`a[href$="${conversationUrl}"]`).click();
  await expect(nurse.getByRole("log").getByText(hello)).toBeVisible();

  // Read receipt reaches the customer live.
  await expect(customer.getByRole("log").getByText("Seen", { exact: true })).toBeVisible({ timeout: 15_000 });

  // Nurse replies; the customer receives it without reloading.
  const reply = `Walaikum Assalam, yes from 10am (${stamp})`;
  await nurse.getByLabel("Message", { exact: true }).fill(reply);
  await nurse.keyboard.press("Enter");
  await expect(customer.getByRole("log").getByText(reply)).toBeVisible({ timeout: 15_000 });

  // Attachments: a photo goes through; a CNIC-named file and a CNIC number do not.
  await customer.locator("#chat-files").setInputFiles({ name: "my CNIC front.png", mimeType: "image/png", buffer: PNG });
  await expect(customer.locator("p[role=alert]")).toContainText("Identity documents (CNIC) cannot be shared");
  await customer.getByLabel("Message", { exact: true }).fill("my number is 35202-1234567-1");
  await customer.getByRole("button", { name: "Send" }).click();
  await expect(customer.locator("p[role=alert]")).toContainText("CNIC numbers cannot be shared");

  await customer.getByLabel("Message", { exact: true }).fill(`Photo of the room (${stamp})`);
  await customer.locator("#chat-files").setInputFiles({ name: "room.png", mimeType: "image/png", buffer: PNG });
  await expect(customer.getByRole("list", { name: "Files to send" })).toContainText("room.png");
  await customer.getByRole("button", { name: "Send" }).click();
  await expect(customer.getByRole("log").getByRole("img", { name: "room.png" }).last()).toBeVisible({ timeout: 15_000 });
  await expect(nurse.getByRole("log").getByRole("img", { name: "room.png" }).last()).toBeVisible({ timeout: 15_000 });

  // Persistence: history survives a reload and a fresh sign-in.
  await customer.reload();
  await expect(customer.getByRole("log").getByText(hello)).toBeVisible();
  await expect(customer.getByRole("log").getByText(reply)).toBeVisible();
  await customer.context().clearCookies();
  const again = await signedInPage(browser, "customer@gharsaathi.test");
  await again.goto(conversationUrl);
  await expect(again.getByRole("log").getByText(reply)).toBeVisible();

  // Outsiders (another provider) cannot open the conversation.
  const physio = await signedInPage(browser, "physio@gharsaathi.test");
  // (The page streams, so the status is sent before the access check: assert on content.)
  await physio.goto(conversationUrl);
  await expect(physio.getByRole("heading", { level: 1 })).toHaveText("Page not found");
  await expect(physio.getByRole("log")).toHaveCount(0);
  expect(await physio.content()).not.toContain(stamp);

  for (const p of [customer, nurse, again, physio]) expect(problemsOf(p), problemsOf(p).join("\n")).toEqual([]);
});
