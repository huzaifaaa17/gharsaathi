import { defineConfig, devices } from "@playwright/test";

// PW_CHANNEL=chrome uses the installed Google Chrome instead of downloading Playwright's browser.
const channel = process.env.PW_CHANNEL || undefined;
// E2E_BASE_URL points the tests at another server (e.g. a production build on a different port).
const baseURL = process.env.E2E_BASE_URL || "http://localhost:3000";

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  // `next dev` compiles each route on first visit; too many parallel workers time out.
  workers: process.env.CI ? undefined : 2,
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    timezoneId: "Asia/Karachi",
    locale: "en-PK",
    trace: "on-first-retry",
  },
  projects: [
    { name: "mobile", use: { ...devices["Pixel 7"], channel } },
    { name: "desktop", use: { ...devices["Desktop Chrome"], channel } },
  ],
  // With E2E_BASE_URL the server is already running (local production build, CI,
  // a Docker container), so Playwright must not start `next dev` itself.
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "npm run dev",
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
