import { test } from "@playwright/test";
import {
  cloudflareTestingBypassHeaders,
  cloudflareTestingDefaultUserAgent,
  getCloudflareTestingBypassSecret,
} from "./helpers/cloudflare-testing-bypass";
import { checkFirebaseGoogleAuthBootstrap } from "./helpers/firebase-google-auth-bootstrap.mjs";
import { isolateBrowserAnalytics } from "./helpers/browser-analytics-isolation.mjs";
import { checkApiEdge, checkNavigation, checkPage, checkSitemap, pageScenarios } from "./helpers/release-smoke-checks.mjs";
import { scopeReleaseBrowserHeaders, scopedReleaseHeaders } from "./helpers/scoped-release-headers.mjs";

test.setTimeout(90_000);

const apiBaseUrl =
  process.env.RELEASE_API_BASE_URL ||
  process.env.API_BASE_URL ||
  "https://api.shorted.com.au";
const appBaseUrl = process.env.BASE_URL || "https://shorted.com.au";

test.use({
  userAgent: cloudflareTestingDefaultUserAgent,
  extraHTTPHeaders: cloudflareTestingBypassHeaders(),
  serviceWorkers: "block",
});

test.beforeEach(async ({ context }) => {
  await scopeReleaseBrowserHeaders(context, appBaseUrl, apiBaseUrl);
  await isolateBrowserAnalytics(context, appBaseUrl);
});

function releaseHeaders(targetUrl = appBaseUrl): Record<string, string> {
  return scopedReleaseHeaders(targetUrl, appBaseUrl, apiBaseUrl,
    cloudflareTestingBypassHeaders({ includeUserAgent: true }));
}

for (const scenario of pageScenarios) {
  test(`${scenario.path} renders real data without runtime/API regressions`, async ({ page }) => {
    await page.setExtraHTTPHeaders(releaseHeaders());
    await checkPage(page, scenario);
  });
}

test("housing suburb navigation to top shorted does not load stale app chunks", async ({ page }) => {
  await page.setExtraHTTPHeaders(releaseHeaders());
  await checkNavigation(page);
});

test("Cloudflare API edge returns data without bot challenges", async ({ request }) => {
  await checkApiEdge(request, apiBaseUrl, releaseHeaders(apiBaseUrl));
});

test("sitemap children contain the expected stock and market data", async ({ request, baseURL }) => {
  test.setTimeout(420_000);
  const target = baseURL || appBaseUrl;
  await checkSitemap(request, target, releaseHeaders(target));
});

test("Firebase Google sign-in bootstrap creates an auth URI with valid API key", async ({
  browser,
}) => {
  await checkFirebaseGoogleAuthBootstrap({
    browser,
    baseUrl: appBaseUrl,
    bypassSecret: getCloudflareTestingBypassSecret(),
    userAgent: cloudflareTestingDefaultUserAgent,
  });
});
