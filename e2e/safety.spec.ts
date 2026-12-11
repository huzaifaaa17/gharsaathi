import { expect, test, type Browser, type Page } from "@playwright/test";

/**
 * Safety and notifications: public safety page, blocking from a profile,
 * reports reaching admins live through Supabase Realtime, the notification
 * centre and the reporter's safety page. Needs the LOCAL seeded database:
 *   E2E_SEED_USERS=1 npx playwright test e2e/safety.spec.ts
 */
const PASSWORD = "GharSaathi-dev-2026!";
// The nurse: no other spec changes her listing (admin.spec unlists the physio).
const PROVIDER_ID = "b0000000-0000-4000-8000-000000000002";

async function signedInPage(browser: Browser, email: string): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email address").fill(email);
  await page.locator("#password").first().fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  return page;
}

test("safety page lists emergency numbers as tap-to-call links", async ({ page }) => {
  await page.goto("/safety");
  await expect(page.getByRole("heading", { level: 1, name: "Safety guidelines" })).toBeVisible();
  await expect(page.locator('a[href="tel:15"]').first()).toBeVisible();
  await expect(page.locator('a[href="tel:1122"]').first()).toBeVisible();
  await expect(page.getByText("GharSaathi is not an emergency service", { exact: false }).first()).toBeVisible();
});

test.describe("signed in", () => {
  test.skip(!process.env.E2E_SEED_USERS, "Set E2E_SEED_USERS=1 to run against the local seeded database.");

  test("customer blocks and unblocks a provider", async ({ browser }) => {
    test.setTimeout(120_000);
    const customer = await signedInPage(browser, "customer@gharsaathi.test");
    await customer.goto("/find/nurses");
    await expect(customer.locator(`a[href$="/providers/${PROVIDER_ID}"]`).first()).toBeVisible();
    await customer.goto(`/providers/${PROVIDER_ID}`);
    await expect(customer.getByRole("button", { name: /^Message/ }).first()).toBeVisible();

    await customer.getByRole("button", { name: "Block", exact: true }).click();
    await customer.getByRole("alertdialog").getByRole("button", { name: "Block", exact: true }).click();
    await expect(customer.getByText(/is blocked\./)).toBeVisible();
    await expect(customer.getByText(/You blocked .+ Unblock them to send a booking request\./)).toBeVisible();
    await expect(customer.getByRole("button", { name: /^Message/ })).toHaveCount(0);

    // Blocked providers disappear from the customer's search results.
    await customer.goto("/find/nurses");
    await expect(customer.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(customer.locator(`a[href$="/providers/${PROVIDER_ID}"]`)).toHaveCount(0);

    // Listed on the safety page, and can be unblocked from there.
    await customer.goto("/account/safety");
    const row = customer.getByRole("listitem").filter({ has: customer.getByRole("button", { name: "Unblock" }) });
    await expect(row).toHaveCount(1);
    await row.getByRole("button", { name: "Unblock" }).click();
    await customer.getByRole("alertdialog").getByRole("button", { name: "Unblock" }).click();
    await expect(customer.getByText("You have not blocked anyone")).toBeVisible();

    await customer.goto(`/providers/${PROVIDER_ID}`);
    await expect(customer.getByRole("button", { name: /^Message/ }).first()).toBeVisible();
    await customer.context().close();
  });

  test("a report notifies admins live and appears in the notification centre", async ({ browser }) => {
    test.setTimeout(150_000);
    const admin = await signedInPage(browser, "admin@gharsaathi.test");
    await admin.goto("/notifications");
    await admin.getByRole("heading", { level: 1, name: "Notifications" }).waitFor();
    // Start from zero unread so the live badge change is unambiguous.
    const markAll = admin.getByRole("button", { name: "Mark all as read" });
    if (await markAll.isEnabled()) {
      await markAll.click();
      await expect(markAll).toBeDisabled();
    }
    await expect(admin.getByTestId("notification-bell")).toHaveAccessibleName("Notifications");

    const customer = await signedInPage(browser, "customer@gharsaathi.test");
    await customer.goto(`/providers/${PROVIDER_ID}`);
    await customer.getByRole("button", { name: "Report", exact: true }).click();
    const dialog = customer.getByRole("dialog");
    await dialog.getByLabel("What happened?").selectOption("fake_profile");
    await dialog.getByLabel("Details").fill(`End-to-end test report ${Date.now().toString(36)}: profile photo looks copied.`);
    await dialog.getByRole("button", { name: "Send report" }).click();
    await expect(customer.getByText("Report sent.", { exact: false })).toBeVisible();

    // Admin: live toast and badge without reloading (Supabase Realtime under RLS).
    await expect(admin.getByText("New safety report").first()).toBeVisible({ timeout: 20_000 });
    await expect(admin.getByTestId("notification-bell")).toHaveAccessibleName(/Notifications, \d+ unread/);

    await admin.reload();
    const item = admin.getByRole("listitem").filter({ hasText: "New safety report" }).first();
    await expect(item).toBeVisible();
    await item.getByRole("button", { name: "Open" }).click();
    await admin.waitForURL(/\/admin\/reports\/[0-9a-f-]{36}$/);
    await expect(admin.getByText("profile photo looks copied", { exact: false })).toBeVisible();

    // The reporter sees it on their safety page.
    await customer.goto("/account/safety");
    await expect(customer.getByText("profile photo looks copied", { exact: false }).first()).toBeVisible();
    await customer.context().close();
    await admin.context().close();
  });
});
