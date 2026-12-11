import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * Production-readiness: route protection by role, and data-leakage checks
 * straight against the Supabase API (what an attacker with the public key and
 * their own account could try). Needs the LOCAL seeded database:
 *   E2E_SEED_USERS=1 npx playwright test e2e/access.spec.ts
 */
test.skip(!process.env.E2E_SEED_USERS, "Set E2E_SEED_USERS=1 to run against the local seeded database.");

const PASSWORD = "GharSaathi-dev-2026!";
const SUPABASE_URL = process.env.E2E_SUPABASE_URL ?? "http://127.0.0.1:54321";
const ANON_KEY = process.env.E2E_SUPABASE_KEY ?? "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH";
const IDS = {
  admin: "a0000000-0000-4000-8000-000000000001",
  customer: "c0000000-0000-4000-8000-000000000001",
  helper: "b0000000-0000-4000-8000-000000000001",
  nurse: "b0000000-0000-4000-8000-000000000002",
};

async function signIn(page: Page, email: string) {
  await page.goto("/login");
  await page.waitForLoadState("networkidle");
  await page.getByLabel("Email address").fill(email);
  await page.locator("#password").first().fill(PASSWORD);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await page.waitForURL((url) => !url.pathname.startsWith("/login"));
}

async function token(request: APIRequestContext, email: string): Promise<string> {
  const r = await request.post(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    headers: { apikey: ANON_KEY },
    data: { email, password: PASSWORD },
  });
  expect(r.ok(), `sign in ${email}`).toBeTruthy();
  return (await r.json()).access_token as string;
}

const headers = (jwt?: string) => ({ apikey: ANON_KEY, Authorization: `Bearer ${jwt ?? ANON_KEY}` });

/** Rows a caller can read from a table (an error such as "permission denied" counts as none). */
async function rows(request: APIRequestContext, path: string, jwt?: string): Promise<unknown[]> {
  const r = await request.get(`${SUPABASE_URL}/rest/v1/${path}`, { headers: headers(jwt) });
  if (!r.ok()) return [];
  return (await r.json()) as unknown[];
}

test.describe("route protection", () => {
  for (const path of ["/notifications", "/account/safety", "/provider/reviews", "/admin/reviews", "/messages"]) {
    test(`${path} sends signed-out visitors to log in`, async ({ page }) => {
      await page.goto(path);
      await expect(page).toHaveURL(/\/login\?next=/);
    });
  }

  test("customers cannot open provider or admin areas", async ({ page }) => {
    await signIn(page, "customer@gharsaathi.test");
    for (const path of ["/provider", "/provider/reviews", "/admin", "/admin/reviews", "/admin/users"]) {
      await page.goto(path);
      await page.waitForURL((u) => !u.pathname.startsWith(path.split("/").slice(0, 2).join("/")) || u.pathname === "/dashboard", { timeout: 15_000 });
      expect(new URL(page.url()).pathname, path).not.toMatch(/^\/(provider|admin)/);
    }
  });

  test("providers cannot open customer or admin areas", async ({ page }) => {
    await signIn(page, "helper@gharsaathi.test");
    for (const path of ["/customer", "/customer/bookings", "/admin", "/admin/reports"]) {
      await page.goto(path);
      await page.waitForURL((u) => !u.pathname.startsWith(path.split("/").slice(0, 2).join("/")), { timeout: 15_000 });
      expect(new URL(page.url()).pathname, path).not.toMatch(/^\/(customer|admin)/);
    }
  });

  test("someone else's booking or conversation is not found", async ({ page }) => {
    await signIn(page, "helper@gharsaathi.test");
    for (const path of ["/provider/bookings/00000000-0000-4000-8000-000000000000", "/messages/00000000-0000-4000-8000-000000000000"]) {
      await page.goto(path);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Page not found");
    }
  });
});

test.describe("data leakage through the Supabase API", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name === "mobile", "API checks run once."));

  test("signed-out visitors read no private data", async ({ request }) => {
    for (const table of [
      "user_private?select=*",
      "identity_verifications?select=*",
      "addresses?select=*",
      "bookings?select=*",
      "conversations?select=*",
      "messages?select=*",
      "notifications?select=*",
      "reports?select=*",
      "user_blocks?select=*",
      "user_roles?select=*",
      "admin_audit_logs?select=*",
      "professional_credentials?select=*",
      "police_verifications?select=*",
    ]) {
      expect(await rows(request, table), table).toEqual([]);
    }
    // Profiles: public providers only, never customers or admins.
    expect(await rows(request, `profiles?select=id&id=eq.${IDS.customer}`)).toEqual([]);
    expect(await rows(request, `profiles?select=id&id=eq.${IDS.admin}`)).toEqual([]);
  });

  test("public search never returns contact, address or CNIC data", async ({ request }) => {
    const r = await request.post(`${SUPABASE_URL}/rest/v1/rpc/search_providers`, { headers: headers(), data: {} });
    expect(r.ok()).toBeTruthy();
    const results = (await r.json()) as Record<string, unknown>[];
    expect(results.length).toBeGreaterThan(0);
    const keys = Object.keys(results[0]!).join(",");
    expect(keys).not.toMatch(/cnic|phone|email|address_line|document/i);
  });

  test("a signed-in customer cannot read other people's private data or act as admin", async ({ request }) => {
    const jwt = await token(request, "customer@gharsaathi.test");
    for (const [table, owner] of [
      ["user_private", "user_id"],
      ["identity_verifications", "user_id"],
      ["addresses", "user_id"],
      ["notifications", "user_id"],
    ] as const) {
      expect(await rows(request, `${table}?select=*&${owner}=eq.${IDS.nurse}`, jwt), table).toEqual([]);
    }
    expect(await rows(request, "admin_audit_logs?select=*", jwt)).toEqual([]);
    expect(await rows(request, `user_roles?select=*&user_id=eq.${IDS.admin}`, jwt)).toEqual([]);

    // Self-assigned admin role is refused.
    const grant = await request.post(`${SUPABASE_URL}/rest/v1/user_roles`, {
      headers: headers(jwt),
      data: { user_id: IDS.customer, role: "admin" },
    });
    expect(grant.ok()).toBeFalsy();
    const viaRpc = await request.post(`${SUPABASE_URL}/rest/v1/rpc/request_role`, { headers: headers(jwt), data: { p_role: "admin" } });
    expect(viaRpc.ok()).toBeFalsy();

    // Admin functions refuse non-admins.
    for (const [fn, data] of [
      ["admin_list_users", {}],
      ["admin_platform_stats", {}],
      ["admin_reveal_cnic", { p_user_id: IDS.nurse }],
      ["admin_set_suspended", { p_user_id: IDS.nurse, p_suspend: true, p_reason: "attack attempt" }],
    ] as const) {
      const r = await request.post(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { headers: headers(jwt), data });
      expect(r.ok(), fn).toBeFalsy();
    }
    // Reminders are cron-only.
    const remind = await request.post(`${SUPABASE_URL}/rest/v1/rpc/send_booking_reminders`, { headers: headers(jwt), data: {} });
    expect(remind.ok()).toBeFalsy();
  });

  test("private documents are readable only by their owner", async ({ request }) => {
    const nurse = await token(request, "nurse@gharsaathi.test");
    const customer = await token(request, "customer@gharsaathi.test");
    const path = `${IDS.nurse}/e2e-${Date.now().toString(36)}.png`;
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

    // Once identity is verified, CNIC images cannot be replaced behind the reviewer's back.
    const cnic = await request.post(`${SUPABASE_URL}/storage/v1/object/identity-documents/${path}`, {
      headers: { ...headers(nurse), "Content-Type": "image/png" },
      data: png,
    });
    expect(cnic.ok()).toBeFalsy();

    const bucket = "police-documents";
    const up = await request.post(`${SUPABASE_URL}/storage/v1/object/${bucket}/${path}`, {
      headers: { ...headers(nurse), "Content-Type": "image/png" },
      data: png,
    });
    expect(up.ok(), await up.text()).toBeTruthy();
    try {
      const own = await request.get(`${SUPABASE_URL}/storage/v1/object/authenticated/${bucket}/${path}`, { headers: headers(nurse) });
      expect(own.ok()).toBeTruthy();
      const other = await request.get(`${SUPABASE_URL}/storage/v1/object/authenticated/${bucket}/${path}`, { headers: headers(customer) });
      expect(other.ok()).toBeFalsy();
      const anon = await request.get(`${SUPABASE_URL}/storage/v1/object/public/${bucket}/${path}`);
      expect(anon.ok()).toBeFalsy();
      // Nobody can upload into someone else's folder.
      for (const b of ["identity-documents", bucket]) {
        const foreign = await request.post(`${SUPABASE_URL}/storage/v1/object/${b}/${IDS.nurse}/intruder.png`, {
          headers: { ...headers(customer), "Content-Type": "image/png" },
          data: png,
        });
        expect(foreign.ok(), b).toBeFalsy();
      }
    } finally {
      await request.delete(`${SUPABASE_URL}/storage/v1/object/${bucket}/${path}`, { headers: headers(nurse) });
    }
  });
});
