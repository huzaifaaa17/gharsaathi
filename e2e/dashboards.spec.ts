import { expect, test, type Page } from "@playwright/test";

/**
 * Signs in as each fictional seed account and opens every dashboard page,
 * failing on server errors, uncaught browser errors or console errors.
 *
 * Needs the LOCAL Supabase stack with supabase/seed.sql loaded (the accounts
 * and the shared dev password exist only there), so it is opt-in:
 *   E2E_SEED_USERS=1 npx playwright test e2e/dashboards.spec.ts
 */
test.skip(!process.env.E2E_SEED_USERS, "Set E2E_SEED_USERS=1 to run against the local seeded database.");

const PASSWORD = "GharSaathi-dev-2026!";

const ROLES = {
  admin: {
    email: "admin@gharsaathi.test",
    pages: [
      "/admin",
      "/admin/verifications/identity",
      "/admin/verifications/identity?status=verified",
      "/admin/verifications/credentials",
      "/admin/verifications/police",
      "/admin/users",
      "/admin/users?role=nurse",
      "/admin/listings",
      "/admin/services",
      "/admin/bookings",
      "/admin/bookings?kind=employment",
      "/admin/reports",
      "/admin/reports?status=resolved",
      "/admin/audit",
      "/admin/audit?area=identity",
      "/admin/reviews",
      "/admin/reviews?filter=hidden",
    ],
    details: ["/admin/users", "/admin/bookings", "/admin/reports", "/admin/verifications/identity?status=verified"],
  },
  customer: {
    email: "customer@gharsaathi.test",
    pages: [
      "/customer",
      "/customer/profile",
      "/customer/bookings",
      "/customer/bookings?tab=requests",
      "/customer/bookings?tab=past",
      "/customer/bookings?tab=all",
      "/customer/jobs",
      "/customer/jobs/new",
      "/customer/favourites",
      "/customer/reviews",
      "/account/safety",
      "/notifications",
      "/notifications?filter=unread",
      "/safety",
      "/messages",
      "/account/verification",
      "/find",
      "/providers/b0000000-0000-4000-8000-000000000001",
      "/providers/b0000000-0000-4000-8000-000000000003",
    ],
    details: ["/customer/bookings?tab=all", "/customer/jobs"],
  },
  helper: {
    email: "helper@gharsaathi.test",
    pages: [
      "/provider",
      "/provider/profile",
      "/provider/services",
      "/provider/availability",
      "/provider/bookings",
      "/provider/bookings?tab=requests",
      "/provider/bookings?tab=all",
      "/provider/jobs",
      "/provider/reviews",
      "/messages",
      "/notifications",
      "/account/safety",
      "/account/police",
    ],
    details: ["/provider/bookings?tab=all"],
  },
  nurse: {
    email: "nurse@gharsaathi.test",
    pages: ["/provider", "/provider/profile", "/provider/services", "/provider/availability", "/provider/bookings?tab=all", "/account/credentials"],
    details: ["/provider/bookings?tab=all"],
  },
  physio: {
    email: "physio@gharsaathi.test",
    pages: ["/provider", "/provider/profile", "/provider/services", "/provider/availability", "/provider/bookings?tab=all", "/account/credentials"],
    details: ["/provider/bookings?tab=all"],
  },
} as const;

function watchErrors(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`console: ${m.text()}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 500) problems.push(`HTTP ${r.status()}: ${r.url()}`);
  });
  return problems;
}

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  // Wait for hydration: typing into the server-rendered form too early gets wiped.
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email address").fill(email);
  await page.locator("#password").first().fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

async function visit(page: Page, path: string) {
  const response = await page.goto(path);
  expect(response?.status(), path).toBeLessThan(400);
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  // Let streamed content settle. Bounded: background segment prefetches can
  // stay open in headless Chrome and would otherwise block "networkidle".
  await page.waitForLoadState("networkidle", { timeout: 5_000 }).catch(() => {});
  // No sideways scrolling on phones: the page must fit the viewport.
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(overflow, `${path} is ${overflow}px wider than the screen`).toBeLessThanOrEqual(1);
}

for (const [role, cfg] of Object.entries(ROLES)) {
  test(`${role} dashboard pages render without errors`, async ({ page }) => {
    test.setTimeout(180_000);
    const problems = watchErrors(page);
    await signIn(page, cfg.email);
    for (const path of cfg.pages) await visit(page, path);

    // Open the first booking / job detail linked from each list, if any.
    for (const list of cfg.details) {
      await page.goto(list);
      const link = page
        .locator(
          'main a[href*="/bookings/"], main a[href*="/jobs/"], main a[href^="/admin/users/"], main a[href^="/admin/reports/"], main a[href^="/admin/verifications/identity/"]',
        )
        .filter({ hasNotText: "Post a job" })
        .first();
      if (await link.count()) {
        const href = await link.getAttribute("href");
        if (href) await visit(page, href);
      }
    }
    expect(problems, problems.join("\n")).toEqual([]);
  });
}
