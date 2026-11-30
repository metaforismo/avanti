import { defineConfig, devices } from "@playwright/test";

// See e2e/server-keep-alive.mjs; also pass it to a server started by hand for E2E_BASE_URL.
// A file URL (a bare path fails on Windows), quoted: NODE_OPTIONS splits on spaces.
const keepAlive = `--import="${new URL("./e2e/server-keep-alive.mjs", import.meta.url).href}"`;

/**
 * End-to-end tests against a running app with the demo seed (`pnpm db:migrate && pnpm db:seed`).
 * Uses the locally installed Chrome, so no browser download is needed.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  // The dev server compiles pages on first visit: allow for that instead of flaking.
  expect: { timeout: 15_000 },
  timeout: 90_000,
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3400",
    channel: "chrome",
    // The citizen flow follows the device language: tests assert the Italian copy.
    locale: "it-IT",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "mobile",
      use: { ...devices["Pixel 7"], channel: "chrome", locale: "it-IT" },
      // Match the file name only: a checkout path containing «citizen» must not pull in helpers.
      testMatch: /[^/]*(citizen|landing|accessibility)[^/]*\.spec\.ts$/,
    },
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], channel: "chrome", locale: "it-IT" },
      testMatch: /[^/]*(console|landing|screenshots)[^/]*\.spec\.ts$/,
    },
    {
      // Bytes and layout shifts per route (e2e/perf-budget.spec.ts); on a phone unless a route
      // says otherwise.
      name: "perf",
      use: { ...devices["Pixel 7"], channel: "chrome", locale: "it-IT" },
      testMatch: /perf-budget\.spec\.ts$/,
    },
  ],
  // With E2E_BASE_URL the tests target an already running app (another port, a preview deploy).
  webServer: process.env.E2E_BASE_URL
    ? undefined
    : {
        command: "pnpm dev",
        env: { NODE_OPTIONS: [process.env.NODE_OPTIONS, keepAlive].filter(Boolean).join(" ") },
        url: "http://localhost:3400/api/health",
        reuseExistingServer: true,
        timeout: 180_000,
      },
});
