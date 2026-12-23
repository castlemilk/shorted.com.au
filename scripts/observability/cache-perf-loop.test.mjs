import assert from "node:assert/strict";
import { test } from "node:test";
import {
  diffBaseline,
  evaluateSlos,
  formatMarkdownReport,
  parseWindow,
  rankNextWins,
  summarizeDocumentCacheAE,
  summarizeFlaggr,
  summarizeImageCacheAE,
  summarizePrometheus,
  summarizeZoneCache,
} from "./cache-perf-loop.mjs";

test("parseWindow resolves supported windows and rejects invalid values", () => {
  assert.equal(parseWindow("15m").minutes, 15);
  assert.equal(parseWindow("24h").flaggrRange, "24h");
  assert.throws(() => parseWindow("99y"), /Unsupported window/);
});

test("summarizeZoneCache separates static/images, _next/image, and public HTML routes", () => {
  const summary = summarizeZoneCache([
    { count: 900, dimensions: { cacheStatus: "hit", clientRequestPath: "/_next/static/chunks/app.js", edgeResponseContentTypeName: "javascript" } },
    { count: 150, dimensions: { cacheStatus: "none", clientRequestPath: "/.webmcp/bridge.js", edgeResponseContentTypeName: "js" } },
    { count: 80, dimensions: { cacheStatus: "hit", clientRequestPath: "/_next/image", edgeResponseContentTypeName: "image/webp" } },
    { count: 20, dimensions: { cacheStatus: "miss", clientRequestPath: "/_next/image", edgeResponseContentTypeName: "image/webp" } },
    { count: 180, dimensions: { cacheStatus: "hit", clientRequestPath: "/shorts/BHP", edgeResponseContentTypeName: "text/html" } },
    { count: 25, dimensions: { cacheStatus: "none", clientRequestPath: "/housing/nsw", edgeResponseContentTypeName: "text/html" } },
    { count: 45, dimensions: { cacheStatus: "dynamic", clientRequestPath: "/calculators", edgeResponseContentTypeName: "text/html" } },
    { count: 50, dimensions: { cacheStatus: "dynamic", clientRequestPath: "/api/auth/session", edgeResponseContentTypeName: "text/html" } },
  ]);

  assert.equal(summary.staticAndImages.total, 1000);
  assert.equal(summary.staticAndImages.hits, 980);
  assert.equal(summary.staticAndImages.hitRatePct, 98);
  assert.equal(summary.staticAndImages.cfSyntheticExcluded, 150);
  assert.equal(summary.nextImage.hitRatePct, 80);
  assert.equal(summary.publicHtml.total, 250);
  assert.equal(summary.publicHtml.hits, 180);
  assert.equal(summary.publicHtml.workerHandled, 25);
  assert.equal(summary.publicHtml.effectiveHitRatePct, 82);
  assert.equal(summary.publicHtml.dynamic, 45);
  assert.deepEqual(summary.topDynamicHtml, [{ path: "/calculators", requests: 45 }]);
});

test("summarizeDocumentCacheAE computes overall and eligible hit rates excluding credentials", () => {
  const summary = summarizeDocumentCacheAE([
    { path: "/housing/nsw", outcome: "hit", reason: "", n: 180 },
    { path: "/housing/nsw", outcome: "kv-hit", reason: "", n: 14 },
    { path: "/housing/nsw", outcome: "miss", reason: "", n: 6 },
    { path: "/ownership/connections", outcome: "bypass", reason: "credentials", n: 20 },
    { path: "/ownership/connections", outcome: "bypass", reason: "next-navigation", n: 15 },
    { path: "/ownership/connections", outcome: "bypass", reason: "other-query", n: 10 },
  ]);

  assert.equal(summary.total, 245);
  assert.equal(summary.eligibleTotal, 210);
  assert.equal(summary.hits, 194);
  assert.equal(summary.kvHits, 14);
  assert.equal(summary.overallHitRatePct, 79.2);
  assert.equal(summary.eligibleHitRatePct, 92.4);
  assert.equal(summary.bypassReasons[0].reason, "credentials");
  assert.equal(summary.bypassReasons[1].reason, "next-navigation");
  assert.equal(summary.bypassReasons[2].reason, "other-query");
});

test("summarizeImageCacheAE groups hit rates by format and upstream host", () => {
  const summary = summarizeImageCacheAE([
    { host: "storage.googleapis.com", outcome: "hit", fmt: "webp", n: 190 },
    { host: "storage.googleapis.com", outcome: "miss", fmt: "webp", n: 10 },
    { host: "kalkinemedia.com", outcome: "hit", fmt: "orig", n: 40 },
    { host: "kalkinemedia.com", outcome: "miss", fmt: "orig", n: 10 },
    { host: "kalkinemedia.com", outcome: "uncacheable", fmt: "orig", n: 5 },
  ]);

  assert.equal(summary.total, 255);
  assert.equal(summary.hits, 230);
  assert.equal(summary.misses, 20);
  assert.equal(summary.bypasses, 5);
  assert.equal(summary.hitRatePct, 92);
  assert.equal(summary.byFmt.find((f) => f.fmt === "webp").hitRatePct, 95);
  assert.equal(summary.byFmt.find((f) => f.fmt === "orig").hitRatePct, 80);
});

test("evaluateSlos, rankNextWins, diffBaseline, and formatMarkdownReport produce actionable output", () => {
  const report = {
    timestamp: "2026-12-18T00:00:00.000Z",
    window: "1h",
    zone: summarizeZoneCache([
      { count: 950, dimensions: { cacheStatus: "hit", clientRequestPath: "/_next/static/a.js", edgeResponseContentTypeName: "javascript" } },
      { count: 50, dimensions: { cacheStatus: "miss", clientRequestPath: "/_next/image", edgeResponseContentTypeName: "image/webp" } },
      { count: 60, dimensions: { cacheStatus: "dynamic", clientRequestPath: "/calculators", edgeResponseContentTypeName: "text/html" } },
      { count: 200, dimensions: { cacheStatus: "dynamic", clientRequestPath: "/housing/nsw", edgeResponseContentTypeName: "text/html" } },
    ]),
    documentCache: summarizeDocumentCacheAE([
      { path: "/housing/nsw", outcome: "hit", reason: "", n: 95 },
      { path: "/housing/nsw", outcome: "miss", reason: "", n: 5 },
      { path: "/housing/nsw", outcome: "bypass", reason: "next-navigation", n: 40 },
      { path: "/top", outcome: "bypass", reason: "other-query", n: 12 },
    ]),
    prometheus: summarizePrometheus({ totalReqs: 10000, error5xxReqs: 5, p95Ms: 142 }),
    flaggr: summarizeFlaggr(
      {
        summary: {
          document: { hits: 388, misses: 32, bypasses: 0, total: 420, hitRate: 92.5 },
          resources: { hits: 882, total: 1000, hitRate: 88.2, savedBytes: 5_242_880, transferBytes: 1_048_576 },
          api: { hits: 910, misses: 90, bypasses: 0, total: 1000, hitRate: 91.0 },
        },
        byOrigin: [{ origin: "vke", requests: 1000, hitRate: 91.0 }],
        topMissApis: [{ path: "/shorts.v1alpha1.ScreenerService/ScreenStocks", missRate: 45, requests: 30, p75Ms: 520 }],
        recommendations: [{ severity: "warning", title: "Enable edge cache on /calculators", detail: "High miss rate" }],
      },
      { impact: [] },
    ),
    liveProbes: [
      { label: "POST GetAvailableDates (proto #2)", status: 200, cacheHeader: "HOT", serverTiming: 'edge;desc="HOT", origin;desc="vke"', exposeHeaders: "X-Shorted-Cache, Server-Timing" },
    ],
    warnings: [],
  };

  report.slos = evaluateSlos(report);
  assert.equal(report.slos.ok, false); // doc eligible hit rate = 95/112 = 84.8% < 90%
  assert.equal(report.slos.failed, 1);
  assert.equal(report.slos.passed, 4);

  report.nextWins = rankNextWins(report);
  assert.ok(report.nextWins.length >= 3);
  assert.ok(report.nextWins.some((w) => w.title.includes("other-query")));
  assert.ok(report.nextWins.some((w) => w.title.includes("/calculators")));
  assert.ok(!report.nextWins.some((w) => w.title.includes("next-navigation")));
  assert.ok(!report.nextWins.some((w) => w.title.includes("/housing/nsw")));

  const diff = diffBaseline(report, {
    timestamp: "2026-12-17T00:00:00.000Z",
    documentCache: { eligibleHitRatePct: 80.0 },
    zone: { staticAndImages: { hitRatePct: 91.0 }, nextImage: { hitRatePct: 50.0 } },
    flaggr: { resourceCacheHitRatePct: 82.0 },
    prometheus: { p95Ms: 180, errorRate5xxPct: 0.1 },
  });
  assert.equal(diff.docEligibleHitRateDeltaPp, 4.8);
  assert.equal(diff.apiP95DeltaMs, -38);

  const md = formatMarkdownReport(report, diff);
  assert.match(md, /# Shorted Cache & Performance Loop \(1h\)/);
  assert.match(md, /## SLO Scorecard/);
  assert.match(md, /## Baseline Delta/);
  assert.match(md, /## Ranked Next Wins/);
  assert.match(md, /Server-Timing/);
});
