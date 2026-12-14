import { expect, test, type Page } from "@playwright/test";

/**
 * Provider availability: weekly "Day off", "Clear all hours", the Reset buttons
 * and whole-day time off. Uses the seeded house helper and restores the seed
 * schedule (Monday–Saturday, 09:00–18:00) at the end. Needs the LOCAL seeded
 * database:
 *   E2E_SEED_USERS=1 npx playwright test e2e/availability.spec.ts --workers=1
 */
const PASSWORD = "GharSaathi-dev-2026!";
const WORKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

test.skip(!process.env.E2E_SEED_USERS, "Set E2E_SEED_USERS=1 to run against the local seeded database.");
test.describe.configure({ mode: "serial" });

async function signIn(page: Page) {
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email address").fill("helper@gharsaathi.test");
  await page.locator("#password").first().fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
  await page.goto("/provider/availability");
  await expect(page.getByRole("heading", { level: 1, name: "Availability" })).toBeVisible();
}

const dayRow = (page: Page, day: string) => page.locator("dl > div").filter({ has: page.locator("dt", { hasText: day }) });
const dayOffLabel = (page: Page, day: string) => dayRow(page, day).locator("span", { hasText: /^Day off$/ });

async function confirm(page: Page) {
  await page.getByRole("alertdialog").getByRole("button", { name: "Yes, continue" }).click();
}

/** A date about a month ahead as YYYY-MM-DD (Pakistan time is close enough here). */
function dateAhead(days: number): string {
  return new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
}

test("a provider can make a weekday a day off and reset the hours form", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);

  // Saturday has hours in the seed; "Day off" removes them after confirmation.
  await expect(dayOffLabel(page, "Saturday")).toHaveCount(0);
  await dayRow(page, "Saturday").getByRole("button", { name: "Day off" }).click();
  await confirm(page);
  await expect(page.getByText("Saturday is now a day off.")).toBeVisible();
  await expect(dayOffLabel(page, "Saturday")).toBeVisible();
  await expect(dayRow(page, "Saturday").getByRole("button", { name: "Day off" })).toHaveCount(0);
  // Other days keep their hours.
  await expect(dayOffLabel(page, "Friday")).toHaveCount(0);

  // Reset puts the add-hours form back to its defaults.
  await page.getByRole("checkbox", { name: "Saturday" }).check();
  await page.getByLabel("From").first().fill("11:00");
  await page.getByLabel("Until").first().fill("12:00");
  await page.getByRole("button", { name: "Reset" }).first().click();
  await expect(page.getByRole("checkbox", { name: "Saturday" })).not.toBeChecked();
  await expect(page.getByLabel("From").first()).toHaveValue("09:00");
  await expect(page.getByLabel("Until").first()).toHaveValue("17:00");
});

test("a provider can add and remove whole days off", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);
  const day = dateAhead(40);

  // Whole days is the default; Reset clears the dates.
  await expect(page.getByRole("radio", { name: "Whole days" })).toHaveAttribute("aria-checked", "true");
  await page.getByLabel("First day off").fill(day);
  await page.getByLabel("Last day off").fill(day);
  await page.getByRole("button", { name: "Reset" }).nth(1).click();
  await expect(page.getByLabel("First day off")).toHaveValue("");

  await page.getByLabel("First day off").fill(day);
  await page.getByLabel("Last day off").fill(day);
  await page.getByRole("button", { name: "Add days off" }).click();
  await expect(page.getByText("Days off added.", { exact: false })).toBeVisible();
  const entry = page.getByRole("listitem").filter({ hasText: "(whole day)" });
  await expect(entry).toHaveCount(1);

  // The same date again overlaps and is refused by the database.
  await page.getByLabel("First day off").fill(day);
  await page.getByLabel("Last day off").fill(day);
  await page.getByRole("button", { name: "Add days off" }).click();
  await expect(page.getByText("This overlaps time off you already added.")).toBeVisible();

  // Specific hours are still available.
  await page.getByRole("radio", { name: "Specific hours" }).click();
  await expect(page.getByRole("button", { name: "Add time off" })).toBeVisible();

  await entry.getByRole("button", { name: "Remove" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Yes, continue" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "(whole day)" })).toHaveCount(0);
});

test("a provider can clear all hours and set them again", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page);

  await page.getByRole("button", { name: "Clear all hours" }).click();
  await confirm(page);
  await expect(page.getByText("All weekly hours removed.")).toBeVisible();
  await expect(page.locator("dl > div span", { hasText: /^Day off$/ })).toHaveCount(7);
  await expect(page.getByRole("button", { name: "Clear all hours" })).toHaveCount(0);

  // Restore the seed schedule: Monday–Saturday, 09:00–18:00.
  for (const day of WORKDAYS) await page.getByRole("checkbox", { name: day }).check();
  await page.getByLabel("From").first().fill("09:00");
  await page.getByLabel("Until").first().fill("18:00");
  await page.getByRole("button", { name: "Add hours" }).click();
  await expect(page.getByText("Working hours added.")).toBeVisible();
  for (const day of WORKDAYS) await expect(dayOffLabel(page, day)).toHaveCount(0);
  await expect(dayOffLabel(page, "Sunday")).toBeVisible();
});
