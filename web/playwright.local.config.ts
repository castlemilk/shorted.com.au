import { defineConfig, devices } from "@playwright/test";
import { SITE } from "./e2e-local/kit";

/**
 * Browser tests on the local copy of shorted. Start it first, then run them through it:
 *
 *   node scripts/local/stack.mjs up
 *   node scripts/local/stack.mjs test
 *
 * Guide: docs/local-stack.md
 */
export default defineConfig({
  testDir: "./e2e-local",
  outputDir: `./test-results/local/${process.env.SHORTED_LOCAL_RUN ?? "run"}`,
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  // The data never changes under a test, so one that fails once has found something.
  retries: 0,
  workers: process.env.CI ? 3 : undefined,
  timeout: 45_000,
  expect: { timeout: 8_000 },
  // "line" says why a test failed as soon as it has, "list" at the end.
  reporter: process.env.CI ? [["line"], ["github"]] : [["list"]],
  // A dozen say that the copy itself is wrong. The rest would only take the machine's time.
  maxFailures: process.env.CI ? 12 : undefined,
  use: {
    baseURL: SITE,
    timezoneId: "Australia/Melbourne",
    locale: "en-AU",
    screenshot: "only-on-failure",
    // No trace: Playwright 1.52 never finishes writing one on Node 26, and each failure waits for it.
    trace: "off",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
  ],
});
