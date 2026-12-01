import { chromium, devices, request as playwrightRequest } from "@playwright/test";
import { checkFirebaseGoogleAuthBootstrap } from "./helpers/firebase-google-auth-bootstrap.mjs";
import { isolateBrowserAnalytics } from "./helpers/browser-analytics-isolation.mjs";
import { checkApiEdge, checkNavigation, checkPage, checkSitemap, pageScenarios } from "./helpers/release-smoke-checks.mjs";
import { scopeReleaseBrowserHeaders, scopedReleaseHeaders } from "./helpers/scoped-release-headers.mjs";

const baseUrl = process.env.BASE_URL || "https://shorted.com.au";
const apiBaseUrl = process.env.RELEASE_API_BASE_URL || "https://api.shorted.com.au";
const bypassSecret =
  process.env.CLOUDFLARE_TESTING_BYPASS_SECRET ||
  process.env.SHORTED_CLOUDFLARE_TESTING_BYPASS_SECRET ||
  process.env.TF_VAR_rate_limit_testing_bypass_secret ||
  "";

if (!bypassSecret) {
  throw new Error("CLOUDFLARE_TESTING_BYPASS_SECRET is required for release smoke");
}

const userAgent = `${devices["Desktop Chrome"].userAgent} Shorted-E2E/1.0`;
const headers = {
  "User-Agent": userAgent,
  "X-Shorted-Testing-Bypass": bypassSecret,
};

const browser = await chromium.launch();
const context = await browser.newContext({
  ...devices["Desktop Chrome"],
  baseURL: baseUrl,
  userAgent,
  extraHTTPHeaders: scopedReleaseHeaders(baseUrl, baseUrl, apiBaseUrl, headers),
  serviceWorkers: "block",
});

try {
  await scopeReleaseBrowserHeaders(context, baseUrl, apiBaseUrl);
  await isolateBrowserAnalytics(context, baseUrl);
  for (const scenario of pageScenarios) {
    console.log(`check page ${scenario.path}`);
    const page = await context.newPage();
    try {
      await checkPage(page, scenario);
    } finally {
      await page.close();
    }
  }

  console.log("check navigation /housing/vic/balwyn -> /top");
  const page = await context.newPage();
  try {
    await checkNavigation(page);
  } finally {
    await page.close();
  }

  const api = await playwrightRequest.newContext();
  try {
    console.log("check Cloudflare API edge");
    await checkApiEdge(api, apiBaseUrl, scopedReleaseHeaders(apiBaseUrl, baseUrl, apiBaseUrl, headers));
    console.log("check sitemap coverage");
    await checkSitemap(api, baseUrl, scopedReleaseHeaders(baseUrl, baseUrl, apiBaseUrl, headers));
  } finally {
    await api.dispose();
  }
  console.log("check Firebase Google auth bootstrap");
  await checkFirebaseGoogleAuthBootstrap({ browser, baseUrl, bypassSecret, userAgent });
  console.log("release smoke passed");
} finally {
  await context.close();
  await browser.close();
}
