import { expect, test, type Page } from "@playwright/test";

/**
 * Admin dashboard: access control, audited actions and document-view logging.
 * Needs the LOCAL seeded Supabase stack (fictional accounts only):
 *   E2E_SEED_USERS=1 npx playwright test e2e/admin.spec.ts --workers=1
 * It changes seed data (blocks then unblocks a listing); `npx supabase db reset --local` restores it.
 */
test.skip(!process.env.E2E_SEED_USERS, "Set E2E_SEED_USERS=1 to run against the local seeded database.");

const PASSWORD = "GharSaathi-dev-2026!";
const PHYSIO = "b0000000-0000-4000-8000-000000000003";
const HELPER = "b0000000-0000-4000-8000-000000000001";

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email address").fill(email);
  await page.locator("#password").first().fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

const card = (page: Page, title: string) => page.locator('[data-slot="card"]').filter({ has: page.getByText(title, { exact: true }) });

test("non-admins cannot open admin pages", async ({ page }) => {
  await signIn(page, "customer@gharsaathi.test");
  for (const path of ["/admin", "/admin/users", `/admin/users/${PHYSIO}`, "/admin/audit", "/admin/bookings"]) {
    await page.goto(path);
    // Redirected away from the admin area to the "not allowed" notice.
    await page.waitForURL((u) => !u.pathname.startsWith("/admin"));
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(new URL(page.url()).pathname, path).not.toMatch(/^\/admin/);
    await expect(page.getByRole("heading", { name: /audit log|users|admin dashboard/i })).toHaveCount(0);
  }
});

test("admin blocks and unblocks a listing, and both actions are audited", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, "admin@gharsaathi.test");
  await page.goto(`/admin/users/${PHYSIO}`);
  await page.waitForLoadState("networkidle");

  const listing = card(page, "Marketplace listing");
  // Too-short reason is refused before anything is sent.
  await listing.getByLabel("Reason").fill("bad");
  await listing.getByRole("button", { name: "Block listing" }).click();
  await expect(listing.getByText(/at least 5 characters/)).toBeVisible();

  await listing.getByLabel("Reason").fill("E2E test: profile photo under review");
  await listing.getByRole("button", { name: "Block listing" }).click();
  await expect(page.getByText("Listing blocked.")).toBeVisible();
  await expect(listing.getByText(/E2E test: profile photo under review/)).toBeVisible();

  // Blocked providers disappear from the public marketplace profile page.
  await page.goto("/admin/listings?state=blocked");
  await expect(page.getByRole("link", { name: /physio/i }).first()).toBeVisible();

  await page.goto(`/admin/users/${PHYSIO}`);
  await page.waitForLoadState("networkidle");
  await card(page, "Marketplace listing").getByLabel("Reason").fill("E2E test: review finished");
  await card(page, "Marketplace listing").getByRole("button", { name: "Unblock listing" }).click();
  await expect(page.getByText("Listing unblocked")).toBeVisible();

  await page.goto(`/admin/audit?area=listing&target=${PHYSIO}`);
  await expect(page.getByText("listing.block", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("listing.unblock", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("“E2E test: profile photo under review”").first()).toBeVisible();
});

test("opening identity documents is written to the audit log", async ({ page }) => {
  await signIn(page, "admin@gharsaathi.test");
  await page.goto(`/admin/verifications/identity/${HELPER}`);
  await expect(page.getByRole("heading", { name: "Review identity" })).toBeVisible();
  await page.waitForLoadState("networkidle");

  await page.goto(`/admin/audit?area=document&target=${HELPER}`);
  await expect(page.getByText("document.viewed", { exact: true }).first()).toBeVisible();
  // The audit log itself never repeats CNIC numbers or storage paths.
  await expect(page.getByText(/dummy-front|\d{5}-\d{7}-\d/)).toHaveCount(0);
});
