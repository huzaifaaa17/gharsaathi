import { expect, test } from "@playwright/test";

/**
 * A customer adds the house helper role, then removes it again from the
 * account page. Needs the LOCAL seeded database:
 *   E2E_SEED_USERS=1 npx playwright test e2e/roles.spec.ts --workers=1
 */
const PASSWORD = "GharSaathi-dev-2026!";

test.skip(!process.env.E2E_SEED_USERS, "Set E2E_SEED_USERS=1 to run against the local seeded database.");
test.describe.configure({ mode: "serial" });

test("a user with two roles can remove one and keep the other", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email address").fill("customer@gharsaathi.test");
  await page.locator("#password").first().fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));

  await page.goto("/account");
  const roles = page.getByRole("list").filter({ has: page.getByText("Customer", { exact: true }) });
  // With a single role there is nothing to remove.
  await expect(page.getByRole("button", { name: /Remove the .+ role/ })).toHaveCount(0);

  await page.getByRole("button", { name: "+ Work as a house helper" }).click();
  await page.waitForURL((url) => url.pathname.startsWith("/onboarding"));
  await page.goto("/account");
  await expect(roles.getByText("House helper", { exact: true })).toBeVisible();

  // Cancelling keeps the role.
  await page.getByRole("button", { name: "Remove the House helper role" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog.getByText("Past bookings, reviews and chats stay visible", { exact: false })).toBeVisible();
  await dialog.getByRole("button", { name: "No, go back" }).click();
  await expect(roles.getByText("House helper", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Remove the House helper role" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Yes, remove role" }).click();
  await expect(page.getByText("House helper role removed.")).toBeVisible();
  await expect(roles.getByText("House helper", { exact: true })).toHaveCount(0);
  await expect(roles.getByText("Customer", { exact: true })).toBeVisible();
  // Back to one role: no remove buttons, and the provider area is closed.
  await expect(page.getByRole("button", { name: /Remove the .+ role/ })).toHaveCount(0);
  await page.goto("/provider");
  await expect(page).not.toHaveURL(/\/provider$/);
});
