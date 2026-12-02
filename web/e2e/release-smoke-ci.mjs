import { chromium, devices, request as playwrightRequest } from "@playwright/test";
import { checkFirebaseGoogleAuthBootstrap } from "./helpers/firebase-google-auth-bootstrap.mjs";
import { isolateBrowserAnalytics } from "./helpers/browser-analytics-isolation.mjs";
import { checkApiEdge, checkNavigation, checkPage, checkSitemap, pageScenarios } from "./helpers/release-smoke-checks.mjs";
import { createReleaseSmokeEvidence, recordApiStatuses } from "./helpers/release-smoke-evidence.mjs";
import { scopeReleaseBrowserHeaders, scopedReleaseHeaders } from "./helpers/scoped-release-headers.mjs";

const baseUrl = process.env.BASE_URL || "https://shorted.com.au";
const apiBaseUrl = process.env.RELEASE_API_BASE_URL || "https://api.shorted.com.au";
const bypassSecret =
  process.env.CLOUDFLARE_TESTING_BYPASS_SECRET ||
  process.env.SHORTED_CLOUDFLARE_TESTING_BYPASS_SECRET ||
  process.env.TF_VAR_rate_limit_testing_bypass_secret ||
  "";

const userAgent = `${devices["Desktop Chrome"].userAgent} Shorted-E2E/1.0`;
const headers = {
  "User-Agent": userAgent,
  "X-Shorted-Testing-Bypass": bypassSecret,
};

const evidence = createReleaseSmokeEvidence(process.env.RELEASE_SMOKE_REPORT);
let browser;
let context;

async function checkInNewPage(id, run) {
  await evidence.check(id, async (recordStatus) => {
    const page = await context.newPage();
    page.on("response", (response) => {
      if (response.request().isNavigationRequest()) {
        recordStatus(response.status());
      }
    });
    try {
      await run(page);
    } finally {
      await page.close();
    }
  });
}

try {
  await evidence.check("setup", async () => {
    if (!bypassSecret) {
      throw new Error("CLOUDFLARE_TESTING_BYPASS_SECRET is required for release smoke");
    }

    browser = await chromium.launch();
    context = await browser.newContext({
      ...devices["Desktop Chrome"],
      baseURL: baseUrl,
      userAgent,
      extraHTTPHeaders: scopedReleaseHeaders(baseUrl, baseUrl, apiBaseUrl, headers),
      serviceWorkers: "block",
    });
    await scopeReleaseBrowserHeaders(context, baseUrl, apiBaseUrl);
    await isolateBrowserAnalytics(context, baseUrl);
  });

  for (const scenario of pageScenarios) {
    console.log(`check page ${scenario.path}`);
    await checkInNewPage(`page:${scenario.path}`, async (page) => {
      await checkPage(page, scenario);
    });
  }

  console.log("check navigation /housing/vic/balwyn -> /top");
  await checkInNewPage("navigation", async (page) => {
    await checkNavigation(page);
  });

  const api = await playwrightRequest.newContext();
  try {
    console.log("check Cloudflare API edge");
    await evidence.check("api_edge", async (recordStatus) => {
      await checkApiEdge(recordApiStatuses(api, recordStatus), apiBaseUrl,
        scopedReleaseHeaders(apiBaseUrl, baseUrl, apiBaseUrl, headers));
    });
    console.log("check sitemap coverage");
    await evidence.check("sitemap", async (recordStatus) => {
      await checkSitemap(recordApiStatuses(api, recordStatus), baseUrl,
        scopedReleaseHeaders(baseUrl, baseUrl, apiBaseUrl, headers));
    });
  } finally {
    await api.dispose();
  }
  console.log("check Firebase Google auth bootstrap");
  await evidence.check("firebase_bootstrap", async () => {
    await checkFirebaseGoogleAuthBootstrap({ browser, baseUrl, bypassSecret, userAgent });
  });
  console.log("release smoke passed");
} finally {
  await context?.close();
  await browser?.close();
}
