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
  reporter: process.env.CI ? [["list"], ["github"]] : [["list"]],
  use: {
    baseURL: SITE,
    timezoneId: "Australia/Melbourne",
    locale: "en-AU",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } },
    { name: "phone", use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } } },
  ],
});
