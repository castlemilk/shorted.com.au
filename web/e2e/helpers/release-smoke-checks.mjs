import assert from "node:assert/strict";
import { siteConfig } from "../../src/@/config/site.ts";
import { PRIVATE_CRAWL_ROOTS } from "../../src/@/lib/seo/crawl-policy.ts";
import { SITEMAP_CHILDREN } from "../../src/@/lib/seo/sitemap-xml.ts";
import { releasePageText } from "./release-page-readiness.mjs";

const appApiPattern =
  /\/(_next\/static\/|shorts\.v1alpha1\.|marketdata\.v1\.|chat\.v1\.|register\.v1\.|api\/)/;

const forbiddenPageText = [
  /Application error/i,
  /Element type is invalid/i,
  /Page changed from static to dynamic/i,
  /cf-mitigated/i,
  /Just a moment/i,
  /No data available/i,
  /NEXT_NOT_FOUND/i,
  /Page Not Found/i,
  /\b404\b/i,
];

export const pageScenarios = [
  {
    path: "/shorts/LOT",
    requiredText: [/LOTUS RESOURCES|LOT/i, /Short Interest|Shorted/i],
  },
  {
    path: "/housing",
    requiredText: [
      /Australian house prices|Housing/i,
      /Sydney|Melbourne|Brisbane|Perth|Adelaide|Hobart|Canberra|Darwin/i,
    ],
  },
  {
    path: "/news",
    requiredText: [/News|Shorted Newsroom/i, /MOST SHORTED|FEATURED INVESTIGATION|Market/i],
  },
  {
    path: "/market/2024-08-21",
    requiredText: [
      /ASX Short Positions|Market/i,
      /Top 50 Shorted Securities/i,
      /Securities with Short Positions/i,
    ],
  },
  {
    path: "/reports",
    // The index lists only the latest ~13 weeks, so a pinned week falls off it
    // as new reports publish. Assert that SOME weekly report is listed; the
    // pinned week is still checked by its direct URL below.
    requiredText: [/Short Selling Reports/i, /Week \d{1,2}, 20\d{2}/i],
  },
  {
    path: "/reports/weekly/2026-W25",
    requiredText: [/Top Shorted Stocks This Week/i, /Stocks Shorted/i, /Week 25, 2026/i],
  },
  {
    path: "/reports/monthly/2026-06",
    requiredText: [/Top Shorted Stocks This Month/i, /Stocks Shorted/i, /June 2026/i],
  },
  {
    path: "/reports/yearly/2025",
    requiredText: [/Year in Review/i, /ASX Short Selling/i, /Top Shorted Stocks/i],
  },
  {
    // The workspace hydrates into a teaser for this signed-out browser.
    // Require a real industry in the teaser to retain the all-"Other" guard.
    path: "/industry-intelligence",
    requiredText: [
      /Industry Intelligence/i,
      /Industry intelligence is a signed-in workspace/i,
      /^Covers [^\n]*\b(?:Materials|Financial Services|Energy|Health Care|Software|Pharmaceuticals|Capital Goods)\b/im,
    ],
    requiredLink: {
      name: "Sign in to open the workspace",
      href: "/signin?callbackUrl=%2Findustry-intelligence",
    },
  },
];

function isIgnorableFailedRequest(url, errorText) {
  return (
    errorText.includes("net::ERR_ABORTED") ||
    url.includes("google-analytics.com") ||
    url.includes("googletagmanager.com") ||
    url.includes("static.cloudflareinsights.com/beacon.min.js") ||
    url.includes("/_vercel/insights/")
  );
}

function isIgnorableAppApiFailure(url, status) {
  return status === 404 && url.includes("/GetCompanyTaxProfile");
}

function isIgnorableConsoleError(text, url = "") {
  return (
    text.includes("Failed to fetch RSC payload") ||
    text.includes("https://errors.authjs.dev#autherror") ||
    (text.includes("static.cloudflareinsights.com/beacon.min.js") &&
      text.includes("x-shorted-testing-bypass")) ||
    text === "Failed to load resource: net::ERR_FAILED" ||
    (url.includes("/cdn-cgi/rum") &&
      text.includes("Failed to load resource: the server responded with a status of 404")) ||
    (url.includes("/GetCompanyTaxProfile") &&
      text.includes("Failed to load resource: the server responded with a status of 404"))
  );
}

/** @param {import("@playwright/test").Page} page */
function attachPageGuards(page) {
  const apiFailures = [];
  const failedRequests = [];
  const consoleErrors = [];

  page.on("response", (response) => {
    const url = response.url();
    const status = response.status();
    if (appApiPattern.test(url) && status >= 400 && !isIgnorableAppApiFailure(url, status)) {
      apiFailures.push(`${status} ${url}`);
    }
  });

  page.on("requestfailed", (request) => {
    const failure = request.failure()?.errorText || "";
    const url = request.url();
    if (!isIgnorableFailedRequest(url, failure)) {
      failedRequests.push(`${request.method()} ${url} ${failure}`);
    }
  });

  page.on("console", (message) => {
    if (
      message.type() === "error" &&
      !isIgnorableConsoleError(message.text(), message.location().url)
    ) {
      consoleErrors.push(message.text());
    }
  });

  return { apiFailures, failedRequests, consoleErrors };
}

/** @param {import("@playwright/test").Page} page @param {string} path */
async function assertManualCloudflareRumBeacon(page, path) {
  const script = page.locator(
    'script[src="https://static.cloudflareinsights.com/beacon.min.js"][data-cf-beacon]',
  );
  await script.first().waitFor({ state: "attached", timeout: 5_000 });
  assert.equal(await script.count(), 1, `${path} must contain one Cloudflare Web Analytics beacon`);
  const config = JSON.parse((await script.getAttribute("data-cf-beacon")) || "{}");
  assert.match(config.token ?? "", /^[a-z0-9]{32}$/i, `${path} has invalid Cloudflare Web Analytics token`);
  assert.equal(config.send?.to, "/cdn-cgi/rum", `${path} should post RUM to the same-origin Cloudflare endpoint`);
  assert.equal(config.spa, undefined, `${path} should use Cloudflare's default SPA tracking`);
}

/**
 * @param {import("@playwright/test").Page} page
 * @param {{path: string, requiredText: RegExp[], requiredLink?: {name: string, href: string}}} scenario
 */
export async function checkPage(page, scenario) {
  const guards = attachPageGuards(page);

  const response = await page.goto(scenario.path, {
    waitUntil: "domcontentloaded",
    timeout: 45_000,
  });
  assert(response, `${scenario.path} did not return a response`);
  assert(response.status() < 400, `${scenario.path} returned HTTP ${response.status()}`);

  const text = await releasePageText(page, scenario.requiredText);
  for (const required of scenario.requiredText) {
    assert.match(text, required, `${scenario.path} missing required text ${required}`);
  }
  for (const forbidden of forbiddenPageText) {
    assert.doesNotMatch(text, forbidden, `${scenario.path} contains forbidden text ${forbidden}`);
  }

  if (scenario.requiredLink) {
    const { name, href } = scenario.requiredLink;
    const link = page.getByRole("link", { name, exact: true });
    await link.waitFor({ state: "visible", timeout: 5_000 });
    assert.equal(await link.getAttribute("href"), href, `${scenario.path} sign-in link has an unexpected href`);
  }

  if (process.env.EXPECT_MANUAL_CLOUDFLARE_RUM === "1") {
    await assertManualCloudflareRumBeacon(page, scenario.path);
  }

  assert.deepEqual(guards.apiFailures, [], `${scenario.path} had failing app API/RPC responses`);
  assert.deepEqual(guards.failedRequests, [], `${scenario.path} had non-ignorable failed requests`);
  assert.deepEqual(guards.consoleErrors, [], `${scenario.path} had console errors`);
}

/**
 * @param {import("@playwright/test").Page} page
 */
export async function checkNavigation(page) {
  const guards = attachPageGuards(page);

  const response = await page.goto("/housing/vic/balwyn?sal=20123", {
    waitUntil: "domcontentloaded",
    timeout: 45_000,
  });
  assert(response, "/housing/vic/balwyn did not return a response");
  assert(response.status() < 400, `/housing/vic/balwyn returned HTTP ${response.status()}`);

  await page.getByRole("link", { name: /top shorted/i }).first().click();
  await page.waitForURL("**/top", { timeout: 30_000 });

  const text = await releasePageText(page, [/Top Shorted|Short Interest|Stocks/i]);
  assert.match(text, /Top Shorted|Short Interest|Stocks/i, "/top missing top-shorted content");
  assert.deepEqual(guards.apiFailures, [], "client navigation had failing app API/RPC/static responses");
  assert.deepEqual(guards.failedRequests, [], "client navigation had non-ignorable failed requests");
  assert.deepEqual(guards.consoleErrors, [], "client navigation had console errors");
}

/** @param {import("@playwright/test").APIResponse} response @param {string} label */
async function assertNoCloudflareChallenge(response, label) {
  assert.notEqual(response.headers()["cf-mitigated"] || "", "challenge", `${label} was challenged`);
  const text = await response.text();
  assert(!text.includes("Just a moment"), `${label} returned Cloudflare challenge HTML`);
  return text;
}

/**
 * @param {import("@playwright/test").APIRequestContext} api
 * @param {string} apiBaseUrl
 * @param {Record<string, string>} headers
 */
export async function checkApiEdge(api, apiBaseUrl, headers = {}) {
  // A redirect must not forward the bypass header outside the checked origin.
  const health = await api.get(`${apiBaseUrl}/health`, { headers, maxRedirects: 0 });
  assert.equal(health.status(), 200, "/health status");
  await assertNoCloudflareChallenge(health, "/health");

  const stockData = await api.post(
    `${apiBaseUrl}/shorts.v1alpha1.ShortedStocksService/GetStockData`,
    {
      headers: { ...headers, "Content-Type": "application/json" },
      maxRedirects: 0,
      data: { productCode: "BHP" },
    },
  );
  assert.equal(stockData.status(), 200, "GetStockData status");
  const stockJson = JSON.parse(await assertNoCloudflareChallenge(stockData, "GetStockData"));
  assert.equal(stockJson.productCode, "BHP");
  assert(Array.isArray(stockJson.points), "GetStockData points should be an array");
  assert(stockJson.points.length > 0, "GetStockData should return points");

  const topShorts = await api.post(
    `${apiBaseUrl}/shorts.v1alpha1.ShortedStocksService/GetTopShorts`,
    {
      headers: { ...headers, "Content-Type": "application/json" },
      maxRedirects: 0,
      data: { limit: 7 },
    },
  );
  assert.equal(topShorts.status(), 200, "GetTopShorts status");
  const topJson = JSON.parse(await assertNoCloudflareChallenge(topShorts, "GetTopShorts"));
  assert(Array.isArray(topJson.timeSeries), "GetTopShorts timeSeries should be an array");
  assert(topJson.timeSeries.length > 0, "GetTopShorts should return timeSeries");
}

// Guards the July 2026 sitemap regression: runtime data-fetch failures
// (SKIP_STATIC_GENERATION at runtime, no-store fetches inside the ISR route)
// silently collapsed the sitemap to a ~1.5k-URL fallback with only 20 stock
// pages. The full sitemap carries ~800 /shorts/ URLs; require a healthy floor.
//
// August 2026: /sitemap.xml is now a sitemapINDEX over per-section children, so
// the same floors are asserted across the children instead of one flat doc. A
// child that silently empties (its RPC failing) is the exact failure this gate
// exists to block, so every listed child must return URLs.
const sitemapChildPaths = SITEMAP_CHILDREN.map((name) => `/${name}`);
const excludedSitemapRoots = [
  ...PRIVATE_CRAWL_ROOTS,
  "/account",
  "/discord/settings",
  "/signin",
  "/signup",
  "/strategies/my",
  "/strategies/alerts",
  "/strategies/compare",
];
const MIN_SITEMAP_TOTAL_URLS = 2500;
const MIN_SITEMAP_STOCK_URLS = 400;

/** @param {string} xml */
function sitemapLocations(xml) {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1].trim());
}

/**
 * @param {import("@playwright/test").APIRequestContext} api
 * @param {string} baseUrl
 * @param {Record<string, string>} headers
 */
export async function checkSitemap(api, baseUrl, headers = {}) {
  // Keep bypass credentials on this deployment even if a route redirects.
  const resp = await api.get(`${baseUrl}/sitemap.xml`, { headers, maxRedirects: 0, timeout: 60_000 });
  assert.equal(resp.status(), 200, "sitemap.xml status");
  const indexXml = await resp.text();

  assert.match(indexXml, /<sitemapindex/, "sitemap.xml is not a sitemapindex");
  const advertisedChildren = sitemapLocations(indexXml).sort();
  const canonicalChildren = sitemapChildPaths.map((path) => `${siteConfig.url}${path}`).sort();
  // Assertion errors may reach CI logs. Keep untrusted URL values out of them.
  assert(
    advertisedChildren.length === canonicalChildren.length &&
      advertisedChildren.every((loc, i) => loc === canonicalChildren[i]),
    "sitemap.xml must list each intended child sitemap exactly once",
  );

  // The index advertises canonical production URLs; fetch only registered
  // paths on BASE_URL so the smoke checks this deployment.
  let totalUrls = 0;
  let shortsChildStockCount = 0;
  const children = [];

  for (const path of sitemapChildPaths) {
    // Children are force-dynamic; the first hit after a deploy pays the fan-out.
    const childResp = await api.get(`${baseUrl}${path}`, { headers, maxRedirects: 0, timeout: 60_000 });
    assert.equal(childResp.status(), 200, `${path} status`);
    const childXml = await childResp.text();
    assert.match(childXml, /<urlset/, `${path} is not a urlset`);

    const pagePaths = sitemapLocations(childXml).map((loc) => {
      const url = URL.parse(loc);
      assert(
        url && url.href === `${siteConfig.url}${url.pathname}`,
        `${path} advertises a noncanonical page URL`,
      );
      return decodeURIComponent(url.pathname);
    });
    assert(pagePaths.length > 0, `${path} is empty (its data fetch is failing)`);
    const excluded = pagePaths.find((pathname) =>
      excludedSitemapRoots.some((root) => pathname === root || pathname.startsWith(`${root}/`)),
    );
    assert(excluded === undefined, `${path} advertises a private or account URL`);
    totalUrls += pagePaths.length;

    if (path === "/sitemap-shorts.xml") {
      shortsChildStockCount = pagePaths.filter((pathname) => /^\/shorts\/[A-Z0-9]+$/.test(pathname)).length;
    }
    console.log(`  ${path}: ${pagePaths.length} URLs`);
    children.push({ path, xml: childXml, pagePaths });
  }

  assert(
    shortsChildStockCount >= MIN_SITEMAP_STOCK_URLS,
    `sitemap-shorts.xml has ${shortsChildStockCount} stock URLs (expected >= ${MIN_SITEMAP_STOCK_URLS} — stock list fell back to the hardcoded fallback)`,
  );
  assert(
    totalUrls >= MIN_SITEMAP_TOTAL_URLS,
    `sitemap children total ${totalUrls} URLs (expected >= ${MIN_SITEMAP_TOTAL_URLS} — runtime data fetches are failing)`,
  );

  return { indexXml, children };
}
