#!/usr/bin/env node
/**
 * Shorted Cache & Performance Improvement-Loop CLI
 *
 * Pulls live cache, origin, and RUM telemetry into a single repeatable snapshot:
 *   1. Cloudflare Zone GraphQL (static assets, /_next/image, public HTML cache ratios + top DYNAMIC paths)
 *   2. Cloudflare Analytics Engine (shorted_document_cache_production + shorted_edge_events_production)
 *   3. Omega VKE Prometheus (shorted-api 5xx rate and p95 latency)
 *   4. Flaggr RUM Cache & Flag Impact API (/api/analytics/cache, /api/analytics/flag-impact)
 *   5. Optional live HTTP probe of Server-Timing & cache headers (--live-probe)
 *
 * Usage:
 *   node scripts/observability/cache-perf-loop.mjs --window=1h
 *   node scripts/observability/cache-perf-loop.mjs --window=15m --live-probe --save-baseline=.cache-baseline.json
 *   node scripts/observability/cache-perf-loop.mjs --window=15m --compare=.cache-baseline.json --strict
 *
 * Credentials are read from environment variables (or optional K8s secret exec) and never logged.
 */

import { execFileSync } from "node:child_process";
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const DEFAULT_CLOUDFLARE_ACCOUNT = "2132ccf47ceb5fff234c34d85490470a";
export const DEFAULT_CLOUDFLARE_ZONE = "41b338d2d75853d7bedb9a93f1e824f1";
export const DEFAULT_FLAGGR_URL = "https://flaggr.dev";
export const DEFAULT_FLAGGR_SITE_ID = "site_869df5560db33f777d73f0f9";

export const DEFAULT_SLO_TARGETS = {
  docEligibleHitRatePct: 90,
  staticImageHitRatePct: 90,
  rumResourceHitRatePct: 85,
  apiErrorRate5xxPct: 0.5,
  apiP95Ms: 250,
};

const WINDOW_SPECS = {
  "15m": { label: "15m", minutes: 15, intervalSql: "15", promRange: "15m", flaggrRange: "1h" },
  "30m": { label: "30m", minutes: 30, intervalSql: "30", promRange: "30m", flaggrRange: "1h" },
  "1h": { label: "1h", minutes: 60, intervalSql: "60", promRange: "1h", flaggrRange: "1h" },
  "6h": { label: "6h", minutes: 360, intervalSql: "360", promRange: "6h", flaggrRange: "24h" },
  "24h": { label: "24h", minutes: 1440, intervalSql: "1440", promRange: "24h", flaggrRange: "24h" },
  "7d": { label: "7d", minutes: 10080, intervalSql: "10080", promRange: "7d", flaggrRange: "7d" },
};

const NON_PUBLIC_HTML_PREFIXES = [
  "/api/",
  "/_next/",
  "/admin",
  "/auth",
  "/signin",
  "/signup",
  "/dashboards",
  "/portfolio",
  "/watchlist",
  "/alerts",
  "/billing",
  "/subscribe",
  "/unsubscribe",
  "/oauth",
  "/discord",
  "/embed",
  "/edge/",
  "/strategies/my",
  "/shorts.v1alpha1.",
  "/marketdata.v1.",
  "/chat.v1.",
  "/register.v1.",
];

const STATIC_EXT_RE = /\.(?:js|css|mjs|wasm|png|jpe?g|webp|avif|svg|ico|woff2?|ttf|otf)$/i;
const HIT_STATUSES = new Set(["hit", "stale", "revalidated", "updating"]);
const CF_SYNTHETIC_PREFIXES = ["/.webmcp/", "/cdn-cgi/"];

export function parseWindow(raw = "1h") {
  const key = String(raw || "1h").trim().toLowerCase();
  const spec = WINDOW_SPECS[key];
  if (!spec) {
    throw new Error(`Unsupported window "${raw}". Supported: ${Object.keys(WINDOW_SPECS).join(", ")}`);
  }
  return spec;
}

export function round1(n) {
  return Number.isFinite(n) ? Math.round(n * 10) / 10 : null;
}

export function pct(num, den) {
  if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0) return null;
  return round1((num / den) * 100);
}

function isStaticOrImage(path, contentType) {
  const ct = String(contentType || "").toLowerCase();
  if (path.startsWith("/_next/static/") || path.startsWith("/_next/image")) return true;
  if (STATIC_EXT_RE.test(path)) return true;
  if (ct.startsWith("image/") || ct.startsWith("font/") || ct.includes("javascript") || ct.includes("css")) {
    return true;
  }
  return false;
}

function isPublicHtmlCandidate(path, contentType) {
  const ct = String(contentType || "").toLowerCase();
  if (!ct.includes("html")) return false;
  if (NON_PUBLIC_HTML_PREFIXES.some((prefix) => path.startsWith(prefix))) return false;
  return true;
}

/**
 * Summarize Cloudflare Zone GraphQL httpRequestsAdaptiveGroups rows.
 */
export function summarizeZoneCache(rows = []) {
  let staticTotal = 0;
  let staticHits = 0;
  let cfSynthetic = 0;
  let nextImageTotal = 0;
  let nextImageHits = 0;
  let htmlTotal = 0;
  let htmlHits = 0;
  let htmlDynamic = 0;
  let htmlWorkerNone = 0;

  const dynamicHtmlByPath = new Map();
  const uncachedStaticByPath = new Map();

  for (const row of rows) {
    const count = Number(row?.count ?? 0);
    if (!Number.isFinite(count) || count <= 0) continue;
    const status = String(row?.dimensions?.cacheStatus || "unknown").toLowerCase();
    const path = String(row?.dimensions?.clientRequestPath || "/");
    const contentType = String(row?.dimensions?.edgeResponseContentTypeName || "");
    const isHit = HIT_STATUSES.has(status);

    // Cloudflare-injected edge scripts (e.g. /.webmcp/bridge.js, /cdn-cgi/*)
    // report cacheStatus="none" in GraphQL without ever contacting origin.
    if (status === "none" && CF_SYNTHETIC_PREFIXES.some((prefix) => path.startsWith(prefix))) {
      cfSynthetic += count;
      continue;
    }

    if (isStaticOrImage(path, contentType)) {
      staticTotal += count;
      if (isHit) staticHits += count;
      else if (status === "dynamic" || status === "miss" || status === "bypass") {
        uncachedStaticByPath.set(path, (uncachedStaticByPath.get(path) || 0) + count);
      }
      if (path.startsWith("/_next/image")) {
        nextImageTotal += count;
        if (isHit) nextImageHits += count;
      }
    } else if (isPublicHtmlCandidate(path, contentType)) {
      htmlTotal += count;
      if (isHit) htmlHits += count;
      else if (status === "none") htmlWorkerNone += count;
      if (status === "dynamic" || status === "bypass") {
        htmlDynamic += count;
        dynamicHtmlByPath.set(path, (dynamicHtmlByPath.get(path) || 0) + count);
      }
    }
  }

  const topDynamicHtml = [...dynamicHtmlByPath.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([path, requests]) => ({ path, requests }));

  const topUncachedStatic = [...uncachedStaticByPath.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([path, requests]) => ({ path, requests }));

  return {
    staticAndImages: {
      total: staticTotal,
      hits: staticHits,
      hitRatePct: pct(staticHits, staticTotal),
      cfSyntheticExcluded: cfSynthetic,
    },
    nextImage: {
      total: nextImageTotal,
      hits: nextImageHits,
      hitRatePct: pct(nextImageHits, nextImageTotal),
    },
    publicHtml: {
      total: htmlTotal,
      hits: htmlHits,
      dynamic: htmlDynamic,
      workerHandled: htmlWorkerNone,
      hitRatePct: pct(htmlHits, htmlTotal),
      effectiveHitRatePct: pct(htmlHits + htmlWorkerNone, htmlTotal),
    },
    topDynamicHtml,
    topUncachedStatic,
  };
}

/**
 * Summarize Cloudflare Analytics Engine `shorted_document_cache_production` rows.
 */
export function summarizeDocumentCacheAE(rows = []) {
  let total = 0;
  let hits = 0;
  let kvHits = 0;
  let misses = 0;
  let bypasses = 0;
  let ineligibleBypasses = 0;
  let unpublished = 0;
  const bypassReasons = new Map();
  const byPath = new Map();

  for (const row of rows) {
    const n = Number(row?.n ?? row?.count ?? 0);
    if (!Number.isFinite(n) || n <= 0) continue;
    const path = String(row?.path ?? row?.index1 ?? "/");
    const outcome = String(row?.outcome ?? row?.blob1 ?? "unknown").toLowerCase();
    const reason = String(row?.reason ?? row?.blob2 ?? "").toLowerCase();

    total += n;
    if (!byPath.has(path)) {
      byPath.set(path, { path, total: 0, ineligibleBypasses: 0, hits: 0, misses: 0, bypasses: 0 });
    }
    const entry = byPath.get(path);
    entry.total += n;

    if (outcome === "hit") {
      hits += n;
      entry.hits += n;
    } else if (outcome === "kv-hit") {
      hits += n;
      kvHits += n;
      entry.hits += n;
    } else if (outcome === "miss") {
      misses += n;
      entry.misses += n;
    } else if (outcome === "bypass") {
      bypasses += n;
      entry.bypasses += n;
      if (reason === "credentials" || reason === "method-or-origin" || reason === "next-navigation") {
        ineligibleBypasses += n;
        entry.ineligibleBypasses += n;
      }
      const key = reason || "unspecified";
      bypassReasons.set(key, (bypassReasons.get(key) || 0) + n);
    } else if (outcome === "unpublished") {
      unpublished += n;
    }
  }

  const eligibleTotal = Math.max(0, total - ineligibleBypasses);
  return {
    total,
    eligibleTotal,
    hits,
    kvHits,
    misses,
    bypasses,
    unpublished,
    overallHitRatePct: pct(hits, total),
    eligibleHitRatePct: pct(hits, eligibleTotal),
    bypassReasons: [...bypassReasons.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([reason, count]) => ({ reason, count })),
    byPath: [...byPath.values()]
      .map((p) => {
        const eligible = Math.max(0, p.total - p.ineligibleBypasses);
        return {
          path: p.path,
          total: p.total,
          hits: p.hits,
          misses: p.misses,
          bypasses: p.bypasses,
          hitRatePct: pct(p.hits, p.total),
          eligibleHitRatePct: pct(p.hits, eligible),
        };
      })
      .sort((a, b) => b.total - a.total)
      .slice(0, 15),
  };
}

/**
 * Summarize Cloudflare Analytics Engine `shorted_image_cache_production` rows.
 */
export function summarizeImageCacheAE(rows = []) {
  let total = 0;
  let hits = 0;
  let misses = 0;
  let bypasses = 0;
  const byFmt = new Map();
  const byHost = new Map();

  for (const row of rows) {
    const n = Number(row?.n ?? row?.count ?? 0);
    if (!Number.isFinite(n) || n <= 0) continue;
    const host = String(row?.host ?? row?.index1 ?? "unknown");
    const outcome = String(row?.outcome ?? row?.blob1 ?? "unknown").toLowerCase();
    const fmt = String(row?.fmt ?? row?.blob2 ?? "unknown").toLowerCase();

    total += n;
    if (!byFmt.has(fmt)) byFmt.set(fmt, { fmt, total: 0, hits: 0, misses: 0 });
    if (!byHost.has(host)) byHost.set(host, { host, total: 0, hits: 0, misses: 0 });
    const f = byFmt.get(fmt);
    const h = byHost.get(host);
    f.total += n;
    h.total += n;

    if (outcome === "hit") {
      hits += n;
      f.hits += n;
      h.hits += n;
    } else if (outcome === "miss") {
      misses += n;
      f.misses += n;
      h.misses += n;
    } else {
      bypasses += n;
    }
  }

  return {
    total,
    hits,
    misses,
    bypasses,
    hitRatePct: pct(hits, hits + misses),
    byFmt: [...byFmt.values()].map((f) => ({ ...f, hitRatePct: pct(f.hits, f.hits + f.misses) })),
    byHost: [...byHost.values()]
      .map((h) => ({ ...h, hitRatePct: pct(h.hits, h.hits + h.misses) }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 8),
  };
}

/**
 * Summarize Omega VKE Prometheus metrics for shorted-api.
 */
export function summarizePrometheus({ totalReqs = null, error5xxReqs = null, p95Ms = null } = {}) {
  const errRatePct =
    totalReqs != null && totalReqs > 0 && error5xxReqs != null
      ? round1((error5xxReqs / totalReqs) * 1000) / 10 // keep 2 decimals via helper below
      : null;
  const errorRate5xxPct =
    totalReqs != null && totalReqs > 0 && error5xxReqs != null
      ? Math.round((error5xxReqs / totalReqs) * 10000) / 100
      : null;
  return {
    totalRequests: totalReqs != null ? Math.round(totalReqs) : null,
    error5xxRequests: error5xxReqs != null ? Math.round(error5xxReqs) : null,
    errorRate5xxPct: errorRate5xxPct ?? errRatePct,
    p95Ms: p95Ms != null && Number.isFinite(p95Ms) ? Math.round(p95Ms) : null,
  };
}

/**
 * Summarize Flaggr RUM `/api/analytics/cache` and `/api/analytics/flag-impact` payloads.
 */
export function summarizeFlaggr(cachePayload = null, impactPayload = null) {
  if (!cachePayload && !impactPayload) return null;
  const summary = cachePayload?.summary ?? null;
  const recommendations = Array.isArray(cachePayload?.recommendations)
    ? cachePayload.recommendations
    : [];
  const rawRoutes = cachePayload?.topMissRoutes ?? cachePayload?.slowestMissRoutes;
  const slowestMissRoutes = Array.isArray(rawRoutes) ? rawRoutes.slice(0, 5) : [];
  const rawEndpoints = cachePayload?.topMissApis ?? cachePayload?.slowestMissEndpoints;
  const slowestMissEndpoints = Array.isArray(rawEndpoints) ? rawEndpoints.slice(0, 5) : [];
  const rawOrigins = cachePayload?.byOrigin ?? cachePayload?.origins;
  const origins = Array.isArray(rawOrigins) ? rawOrigins : [];
  const flagImpacts = Array.isArray(impactPayload?.impact) ? impactPayload.impact : [];

  return {
    docCacheHitRatePct: summary?.document?.hitRate ?? summary?.docCacheHitRate ?? null,
    resourceCacheHitRatePct: summary?.resources?.hitRate ?? summary?.resourceCacheHitRate ?? null,
    apiCacheHitRatePct: summary?.api?.hitRate ?? summary?.apiCacheHitRate ?? null,
    savedBytes: summary?.resources?.savedBytes ?? summary?.savedBytes ?? null,
    transferBytes: summary?.resources?.transferBytes ?? summary?.transferBytes ?? null,
    pageviews: summary?.document?.total ?? summary?.pageviews ?? null,
    origins,
    slowestMissRoutes,
    slowestMissEndpoints,
    recommendations,
    flagImpacts,
  };
}

/**
 * Evaluate SLOs against targets. Returns pass/fail/skip for each SLO.
 */
export function evaluateSlos(report, targets = DEFAULT_SLO_TARGETS) {
  const checks = [];

  const checkMin = (id, label, actual, target, unit = "%") => {
    if (actual == null) {
      checks.push({ id, label, status: "skip", actual: null, target, unit });
      return;
    }
    checks.push({
      id,
      label,
      status: actual >= target ? "pass" : "fail",
      actual,
      target,
      unit,
      comparator: ">=",
    });
  };

  const checkMax = (id, label, actual, target, unit = "") => {
    if (actual == null) {
      checks.push({ id, label, status: "skip", actual: null, target, unit });
      return;
    }
    checks.push({
      id,
      label,
      status: actual <= target ? "pass" : "fail",
      actual,
      target,
      unit,
      comparator: "<=",
    });
  };

  checkMin(
    "doc-eligible-hit-rate",
    "Document Worker Eligible Hit Rate",
    report.documentCache?.eligibleHitRatePct ?? null,
    targets.docEligibleHitRatePct,
    "%",
  );
  checkMin(
    "static-image-hit-rate",
    "Static + Image Edge Hit Rate",
    report.zone?.staticAndImages?.hitRatePct ?? null,
    targets.staticImageHitRatePct,
    "%",
  );
  checkMin(
    "rum-resource-hit-rate",
    "Flaggr RUM Resource Hit Rate",
    report.flaggr?.resourceCacheHitRatePct ?? null,
    targets.rumResourceHitRatePct,
    "%",
  );
  checkMax(
    "api-5xx-rate",
    "VKE API 5xx Error Rate",
    report.prometheus?.errorRate5xxPct ?? null,
    targets.apiErrorRate5xxPct,
    "%",
  );
  checkMax(
    "api-p95-ms",
    "VKE API (/rpc) p95 Latency",
    report.prometheus?.p95Ms ?? null,
    targets.apiP95Ms,
    "ms",
  );

  const failed = checks.filter((c) => c.status === "fail").length;
  const passed = checks.filter((c) => c.status === "pass").length;
  const skipped = checks.filter((c) => c.status === "skip").length;

  return { ok: failed === 0, passed, failed, skipped, checks };
}

/**
 * Rank highest-leverage next improvements from all collected signals.
 */
export function rankNextWins(report) {
  const wins = [];

  for (const r of report.documentCache?.bypassReasons || []) {
    if (r.reason === "credentials" || r.reason === "method-or-origin" || r.reason === "next-navigation") continue;
    if (r.count >= 5) {
      wins.push({
        priority: r.count >= 50 ? "high" : "medium",
        score: r.count * 2,
        source: "cloudflare-ae",
        title: `Eliminate document-cache "${r.reason}" bypasses (${r.count} reqs)`,
        detail: `Inspect services/edge-worker/public-documents.js bypassReason() for "${r.reason}" triggers.`,
      });
    }
  }

  const workerCachedPaths = new Set(
    (report.documentCache?.byPath || [])
      .filter((p) => p.total >= 5 && (p.eligibleHitRatePct ?? p.hitRatePct ?? 0) >= 80)
      .map((p) => p.path),
  );

  for (const row of report.zone?.topDynamicHtml || []) {
    if (workerCachedPaths.has(row.path)) continue;
    if (row.requests >= 10) {
      wins.push({
        priority: row.requests >= 50 ? "high" : "medium",
        score: row.requests,
        source: "cloudflare-zone",
        title: `Cache public DYNAMIC HTML route ${row.path} (${row.requests} reqs)`,
        detail: `Route is hitting Vercel as DYNAMIC. Check x-shorted-document header, query filters, or add to public-documents.js.`,
      });
    }
  }

  if (
    report.zone?.nextImage?.total >= 20 &&
    report.zone?.nextImage?.hitRatePct != null &&
    report.zone.nextImage.hitRatePct < 85
  ) {
    wins.push({
      priority: "medium",
      score: Math.round((85 - report.zone.nextImage.hitRatePct) * 3),
      source: "cloudflare-zone",
      title: `Improve /_next/image hit rate (${report.zone.nextImage.hitRatePct}% across ${report.zone.nextImage.total} reqs)`,
      detail: "Verify image widths/quality standardization and Cloudflare cache_next_image_optimizer expression.",
    });
  }

  for (const rec of report.flaggr?.recommendations || []) {
    wins.push({
      priority: rec.severity === "critical" ? "high" : rec.severity === "warning" ? "medium" : "low",
      score: rec.severity === "critical" ? 120 : rec.severity === "warning" ? 60 : 20,
      source: "flaggr-rum",
      title: rec.title,
      detail: rec.detail || rec.action || "",
    });
  }

  for (const ep of (report.flaggr?.slowestMissEndpoints || []).slice(0, 3)) {
    if ((ep.missRate ?? 0) >= 30 && (ep.requests ?? 0) >= 10) {
      wins.push({
        priority: (ep.p75Ms ?? 0) >= 400 ? "high" : "medium",
        score: Math.round((ep.requests || 0) * ((ep.missRate || 0) / 100)),
        source: "flaggr-rum",
        title: `Allowlist/prewarm slow RUM RPC ${ep.path} (${ep.missRate}% miss, p75 ${ep.p75Ms}ms)`,
        detail: "Verify PUBLIC_READ_RPCS / KV_CACHEABLE_METHODS in services/edge-worker/worker.js and PROTO_PREWARM_ENDPOINTS in prewarm.js.",
      });
    }
  }

  return wins.sort((a, b) => b.score - a.score).slice(0, 10);
}

/**
 * Compute deltas between current report and a previously saved baseline report.
 */
export function diffBaseline(current, baseline) {
  if (!baseline) return null;
  const delta = (a, b) => (a != null && b != null ? round1(a - b) : null);
  return {
    baselineTimestamp: baseline.timestamp || null,
    docEligibleHitRateDeltaPp: delta(
      current.documentCache?.eligibleHitRatePct ?? null,
      baseline.documentCache?.eligibleHitRatePct ?? null,
    ),
    staticImageHitRateDeltaPp: delta(
      current.zone?.staticAndImages?.hitRatePct ?? null,
      baseline.zone?.staticAndImages?.hitRatePct ?? null,
    ),
    nextImageHitRateDeltaPp: delta(
      current.zone?.nextImage?.hitRatePct ?? null,
      baseline.zone?.nextImage?.hitRatePct ?? null,
    ),
    rumResourceHitRateDeltaPp: delta(
      current.flaggr?.resourceCacheHitRatePct ?? null,
      baseline.flaggr?.resourceCacheHitRatePct ?? null,
    ),
    apiP95DeltaMs: delta(
      current.prometheus?.p95Ms ?? null,
      baseline.prometheus?.p95Ms ?? null,
    ),
    api5xxDeltaPp: delta(
      current.prometheus?.errorRate5xxPct ?? null,
      baseline.prometheus?.errorRate5xxPct ?? null,
    ),
  };
}

function fmtSigned(val, unit) {
  if (val == null) return "n/a";
  const sign = val > 0 ? "+" : "";
  return `${sign}${val}${unit}`;
}

export function formatMarkdownReport(report, diff = null) {
  const lines = [];
  lines.push(`# Shorted Cache & Performance Loop (${report.window})`);
  lines.push(`Generated: \`${report.timestamp}\``);
  lines.push("");
  lines.push("## SLO Scorecard");
  lines.push("| SLO | Status | Actual | Target |");
  lines.push("| --- | --- | ---: | ---: |");
  for (const c of report.slos.checks) {
    const icon = c.status === "pass" ? "PASS" : c.status === "fail" ? "FAIL" : "SKIP";
    const actualStr = c.actual == null ? "n/a" : `${c.actual}${c.unit}`;
    const targetStr = `${c.comparator || ""} ${c.target}${c.unit}`.trim();
    lines.push(`| ${c.label} | ${icon} | ${actualStr} | ${targetStr} |`);
  }
  lines.push("");

  if (diff) {
    lines.push(`## Baseline Delta (vs \`${diff.baselineTimestamp || "saved"}\`)`);
    lines.push(
      `- Doc Worker Eligible Hit Rate: ${fmtSigned(diff.docEligibleHitRateDeltaPp, "pp")}`,
    );
    lines.push(
      `- Static + Image Edge Hit Rate: ${fmtSigned(diff.staticImageHitRateDeltaPp, "pp")}`,
    );
    lines.push(
      `- \`/_next/image\` Hit Rate: ${fmtSigned(diff.nextImageHitRateDeltaPp, "pp")}`,
    );
    lines.push(
      `- Flaggr RUM Resource Hit Rate: ${fmtSigned(diff.rumResourceHitRateDeltaPp, "pp")}`,
    );
    lines.push(`- VKE API p95 Latency: ${fmtSigned(diff.apiP95DeltaMs, "ms")}`);
    lines.push(`- VKE API 5xx Rate: ${fmtSigned(diff.api5xxDeltaPp, "pp")}`);
    lines.push("");
  }

  if (report.documentCache) {
    const d = report.documentCache;
    lines.push("## Document Worker Cache (Cloudflare AE)");
    lines.push(
      `- Overall: **${d.overallHitRatePct ?? "n/a"}%** (${d.hits}/${d.total}, KV hits: ${d.kvHits}) · Eligible: **${d.eligibleHitRatePct ?? "n/a"}%** (${d.hits}/${d.eligibleTotal})`,
    );
    if (d.bypassReasons.length > 0) {
      lines.push(
        `- Bypasses: ${d.bypassReasons.map((b) => `\`${b.reason}\`=${b.count}`).join(", ")}`,
      );
    }
    lines.push("");
  }

  if (report.imageCache && report.imageCache.total > 0) {
    const img = report.imageCache;
    lines.push("## Image Worker Cache (Cloudflare AE)");
    lines.push(
      `- Hit Rate: **${img.hitRatePct ?? "n/a"}%** (${img.hits}/${img.hits + img.misses}, bypass=${img.bypasses})`,
    );
    if (img.byFmt.length > 0) {
      lines.push(
        `- By Format: ${img.byFmt.map((f) => `\`${f.fmt}\`=${f.hitRatePct ?? "n/a"}% (${f.hits}/${f.hits + f.misses})`).join(", ")}`,
      );
    }
    if (img.byHost.length > 0) {
      lines.push(
        `- By Host: ${img.byHost.slice(0, 5).map((h) => `\`${h.host}\`=${h.hitRatePct ?? "n/a"}% (${h.total})`).join(", ")}`,
      );
    }
    lines.push("");
  }

  if (report.zone) {
    const z = report.zone;
    lines.push("## Cloudflare Zone Edge Cache");
    lines.push(
      `- Static + Images: **${z.staticAndImages.hitRatePct ?? "n/a"}%** (${z.staticAndImages.hits}/${z.staticAndImages.total})`,
    );
    lines.push(
      `- \`/_next/image\`: **${z.nextImage.hitRatePct ?? "n/a"}%** (${z.nextImage.hits}/${z.nextImage.total})`,
    );
    const workerKvSuffix = z.publicHtml.workerHandled
      ? `, worker-served=${z.publicHtml.workerHandled}, effective=${z.publicHtml.effectiveHitRatePct ?? "n/a"}%`
      : "";
    lines.push(
      `- Public HTML (Zone): **${z.publicHtml.hitRatePct ?? "n/a"}%** (${z.publicHtml.hits}/${z.publicHtml.total}, dynamic=${z.publicHtml.dynamic}${workerKvSuffix})`,
    );
    if (z.topDynamicHtml.length > 0) {
      lines.push(
        `- Top DYNAMIC public HTML: ${z.topDynamicHtml
          .slice(0, 6)
          .map((r) => `\`${r.path}\` (${r.requests})`)
          .join(", ")}`,
      );
    }
    lines.push("");
  }

  if (report.prometheus) {
    const p = report.prometheus;
    lines.push("## Omega VKE Origin (`shorted-api`)");
    lines.push(
      `- Requests: ${p.totalRequests ?? "n/a"} · 5xx: ${p.error5xxRequests ?? "n/a"} (${p.errorRate5xxPct ?? "n/a"}%) · p95: ${p.p95Ms ?? "n/a"}ms`,
    );
    lines.push("");
  }

  if (report.flaggr) {
    const f = report.flaggr;
    lines.push("## Flaggr RUM Cache & Origin Analytics");
    lines.push(
      `- Doc Hit: **${f.docCacheHitRatePct ?? "n/a"}%** · Resource Hit: **${f.resourceCacheHitRatePct ?? "n/a"}%** · API Hit: **${f.apiCacheHitRatePct ?? "n/a"}%**`,
    );
    if (f.savedBytes != null) {
      lines.push(`- Browser Bytes Saved by Cache: ${(f.savedBytes / (1024 * 1024)).toFixed(2)} MB`);
    }
    lines.push("");
  }

  if (report.liveProbes?.length) {
    lines.push("## Live HTTP Probes");
    lines.push("| Target | Status | Cache Header | Server-Timing | Expose-Headers |");
    lines.push("| --- | ---: | --- | --- | --- |");
    for (const p of report.liveProbes) {
      lines.push(
        `| \`${p.label}\` | ${p.status ?? "err"} | \`${p.cacheHeader || "-"}\` | \`${p.serverTiming || "-"}\` | \`${p.exposeHeaders || "-"}\` |`,
      );
    }
    lines.push("");
  }

  lines.push("## Ranked Next Wins");
  if (report.nextWins.length === 0) {
    lines.push("- No high-impact cache regressions detected in this window.");
  } else {
    report.nextWins.forEach((w, idx) => {
      lines.push(`${idx + 1}. **[${w.priority.toUpperCase()}]** ${w.title} — ${w.detail}`);
    });
  }

  if (report.warnings?.length) {
    lines.push("");
    lines.push("## Collector Notes");
    for (const w of report.warnings) lines.push(`- ${w}`);
  }

  return lines.join("\n");
}

// ---------------------------------------------------------------------------
// Live data fetchers (used only when running CLI)
// ---------------------------------------------------------------------------

function resolveCloudflareToken() {
  if (process.env.CLOUDFLARE_ANALYTICS_TOKEN?.trim()) {
    return process.env.CLOUDFLARE_ANALYTICS_TOKEN.trim();
  }
  const kubeconfig = process.env.KUBECONFIG || `${process.env.HOME}/.kube/paprika-vke`;
  try {
    const token = execFileSync(
      "kubectl",
      [
        "--kubeconfig",
        kubeconfig,
        "-n",
        "shorted-jobs",
        "exec",
        "deploy/shorted-cloud-usage-web-cache",
        "-c",
        "collector",
        "--",
        "cat",
        "/var/run/shorted-cloudflare/token",
      ],
      { encoding: "utf8", timeout: 10000, stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
    return token || null;
  } catch {
    return null;
  }
}

async function fetchCloudflareZone(token, zoneId, windowSpec) {
  const end = new Date();
  const start = new Date(end.getTime() - windowSpec.minutes * 60 * 1000);
  const query = `query ZoneCache($zone: string!, $start: Time!, $end: Time!) {
    viewer {
      zones(filter: { zoneTag: $zone }) {
        httpRequestsAdaptiveGroups(
          limit: 500,
          orderBy: [count_DESC],
          filter: {
            requestSource: "eyeball",
            edgeResponseStatus: 200,
            datetime_geq: $start,
            datetime_lt: $end
          }
        ) {
          count
          dimensions {
            cacheStatus
            clientRequestPath
            edgeResponseContentTypeName
          }
        }
      }
    }
  }`;
  const resp = await fetch("https://api.cloudflare.com/client/v4/graphql", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      query,
      variables: { zone: zoneId, start: start.toISOString(), end: end.toISOString() },
    }),
  });
  if (!resp.ok) throw new Error(`Cloudflare GraphQL HTTP ${resp.status}`);
  const data = await resp.json();
  if (data.errors?.length) throw new Error(data.errors[0].message || "GraphQL error");
  const rows = data?.data?.viewer?.zones?.[0]?.httpRequestsAdaptiveGroups || [];
  return summarizeZoneCache(rows);
}

async function fetchDocumentCacheAE(token, accountId, windowSpec) {
  const sql = `
    SELECT
      index1 AS path,
      blob1 AS outcome,
      blob2 AS reason,
      SUM(_sample_interval) AS n
    FROM shorted_document_cache_production
    WHERE timestamp >= NOW() - INTERVAL '${windowSpec.intervalSql}' MINUTE
    GROUP BY path, outcome, reason
    ORDER BY n DESC
    LIMIT 200
  `;
  const resp = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/analytics_engine/sql`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: sql,
    },
  );
  if (!resp.ok) throw new Error(`Cloudflare AE HTTP ${resp.status}`);
  const data = await resp.json();
  return summarizeDocumentCacheAE(data.data || []);
}

async function fetchImageCacheAE(token, accountId, windowSpec) {
  const sql = `
    SELECT
      index1 AS host,
      blob1 AS outcome,
      blob2 AS fmt,
      SUM(_sample_interval) AS n
    FROM shorted_image_cache_production
    WHERE timestamp >= NOW() - INTERVAL '${windowSpec.intervalSql}' MINUTE
    GROUP BY host, outcome, fmt
    ORDER BY n DESC
    LIMIT 100
  `;
  const resp = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/analytics_engine/sql`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: sql,
    },
  );
  if (!resp.ok) return null;
  const data = await resp.json();
  return summarizeImageCacheAE(data.data || []);
}

async function queryPromQL(expr) {
  if (process.env.PROMETHEUS_URL?.trim()) {
    const base = process.env.PROMETHEUS_URL.trim().replace(/\/+$/, "");
    const url = `${base}/api/v1/query?query=${encodeURIComponent(expr)}`;
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Prometheus HTTP ${resp.status}`);
    const body = await resp.json();
    const val = body?.data?.result?.[0]?.value?.[1];
    return val != null ? Number(val) : null;
  }
  const kubeconfig = process.env.KUBECONFIG || `${process.env.HOME}/.kube/paprika-vke`;
  const raw = execFileSync(
    "kubectl",
    [
      "--kubeconfig",
      kubeconfig,
      "-n",
      "cuttlefish",
      "exec",
      "deploy/cuttlefish-controlplane-release-prometheus",
      "--",
      "wget",
      "-qO-",
      `http://localhost:9090/api/v1/query?query=${encodeURIComponent(expr)}`,
    ],
    { encoding: "utf8", timeout: 10000, stdio: ["ignore", "pipe", "ignore"] },
  );
  const body = JSON.parse(raw);
  const val = body?.data?.result?.[0]?.value?.[1];
  return val != null ? Number(val) : null;
}

async function fetchPrometheus(windowSpec) {
  const r = windowSpec.promRange;
  const [totalReqs, error5xxReqs, p95Ms] = await Promise.all([
    queryPromQL(`sum(increase(http_server_duration_milliseconds_count{job="shorted-api"}[${r}]))`),
    queryPromQL(
      `sum(increase(http_server_duration_milliseconds_count{job="shorted-api",http_status_code=~"5.."}[${r}])) or vector(0)`,
    ),
    queryPromQL(
      `histogram_quantile(0.95, sum by (le) (rate(http_server_duration_milliseconds_bucket{job="shorted-api",http_route="/rpc"}[${r}])))`,
    ),
  ]);
  return summarizePrometheus({ totalReqs, error5xxReqs, p95Ms });
}

function resolveFlaggrCredentials() {
  const envKey = process.env.FLAGGR_API_KEY?.trim();
  const envUrl = process.env.FLAGGR_API_URL?.trim();
  if (envKey) {
    return { apiKey: envKey, baseUrl: (envUrl || DEFAULT_FLAGGR_URL).replace(/\/+$/, "") };
  }
  const home = process.env.HOME;
  if (!home) return null;
  try {
    const cfg = JSON.parse(readFileSync(`${home}/.flaggr/config.json`, "utf8"));
    const apiKey = String(cfg?.api_token || cfg?.apiKey || cfg?.token || "").trim();
    if (!apiKey) return null;
    const baseUrl = String(envUrl || cfg?.api_url || DEFAULT_FLAGGR_URL).trim().replace(/\/+$/, "");
    return { apiKey, baseUrl };
  } catch {
    return null;
  }
}

async function fetchFlaggr(windowSpec) {
  const creds = resolveFlaggrCredentials();
  if (!creds) return null;
  const siteId = process.env.FLAGGR_SITE_ID || DEFAULT_FLAGGR_SITE_ID;
  const headers = { Authorization: `Bearer ${creds.apiKey}` };
  const [cacheRes, impactRes] = await Promise.all([
    fetch(`${creds.baseUrl}/api/analytics/cache?siteId=${encodeURIComponent(siteId)}&range=${windowSpec.flaggrRange}`, {
      headers,
    }),
    fetch(
      `${creds.baseUrl}/api/analytics/flag-impact?siteId=${encodeURIComponent(siteId)}&range=${windowSpec.flaggrRange}`,
      { headers },
    ),
  ]);
  if (!cacheRes.ok && !impactRes.ok) {
    let reason = `HTTP ${cacheRes.status}`;
    try {
      const errBody = await cacheRes.json();
      if (errBody?.error) reason = `HTTP ${cacheRes.status}: ${errBody.error}`;
    } catch {
      // Ignore non-JSON error body
    }
    throw new Error(`${reason} (siteId=${siteId})`);
  }
  const cachePayload = cacheRes.ok ? await cacheRes.json() : null;
  const impactPayload = impactRes.ok ? await impactRes.json() : null;
  return summarizeFlaggr(cachePayload, impactPayload);
}

async function runLiveProbes() {
  const probes = [];
  const docTargets = [
    { label: "GET /top", url: "https://shorted.com.au/top" },
    { label: "GET /calculators?tab=squeeze", url: "https://shorted.com.au/calculators?tab=squeeze" },
    { label: "GET /ownership/notices", url: "https://shorted.com.au/ownership/notices" },
    { label: "GET /strategies/short-backtest", url: "https://shorted.com.au/strategies/short-backtest" },
  ];
  for (const t of docTargets) {
    try {
      const resp = await fetch(t.url, {
        headers: { accept: "text/html", "user-agent": "Mozilla/5.0 Shorted-PerfLoop/1.0" },
      });
      probes.push({
        label: t.label,
        status: resp.status,
        cacheHeader: resp.headers.get("x-shorted-document-cache") || resp.headers.get("cf-cache-status") || "",
        serverTiming: resp.headers.get("server-timing") || "",
        exposeHeaders: "",
      });
      await resp.body?.cancel();
    } catch (err) {
      probes.push({ label: t.label, status: null, cacheHeader: err.message, serverTiming: "", exposeHeaders: "" });
    }
  }

  // Probe unary Connect binary RPC twice so the second request exercises HOT/HIT
  const rpcUrl = "https://api.shorted.com.au/shorts.v1alpha1.ShortedStocksService/GetAvailableDates";
  for (let i = 1; i <= 2; i++) {
    try {
      const resp = await fetch(rpcUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/proto",
          "Connect-Protocol-Version": "1",
          Origin: "https://shorted.com.au",
        },
        body: new Uint8Array(0),
      });
      probes.push({
        label: `POST GetAvailableDates (proto #${i})`,
        status: resp.status,
        cacheHeader: resp.headers.get("x-shorted-cache") || "",
        serverTiming: resp.headers.get("server-timing") || "",
        exposeHeaders: resp.headers.get("access-control-expose-headers") || "",
      });
      await resp.body?.cancel();
    } catch (err) {
      probes.push({
        label: `POST GetAvailableDates (proto #${i})`,
        status: null,
        cacheHeader: err.message,
        serverTiming: "",
        exposeHeaders: "",
      });
    }
  }
  return probes;
}

function parseCliArgs(argv) {
  const args = {
    window: "1h",
    format: "md",
    saveBaseline: null,
    compare: null,
    liveProbe: false,
    strict: false,
  };
  for (const raw of argv) {
    if (raw === "--json") args.format = "json";
    else if (raw === "--md") args.format = "md";
    else if (raw === "--live-probe") args.liveProbe = true;
    else if (raw === "--strict") args.strict = true;
    else if (raw.startsWith("--window=")) args.window = raw.slice("--window=".length);
    else if (raw.startsWith("--save-baseline=")) args.saveBaseline = raw.slice("--save-baseline=".length);
    else if (raw.startsWith("--compare=")) args.compare = raw.slice("--compare=".length);
  }
  return args;
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const windowSpec = parseWindow(args.window);
  const warnings = [];

  const cfToken = resolveCloudflareToken();
  const cfZone = process.env.CLOUDFLARE_ZONE_ID || DEFAULT_CLOUDFLARE_ZONE;
  const cfAccount = process.env.CLOUDFLARE_ACCOUNT_ID || DEFAULT_CLOUDFLARE_ACCOUNT;

  let zone = null;
  let documentCache = null;
  let imageCache = null;
  if (cfToken) {
    const [zoneRes, aeRes, imgRes] = await Promise.allSettled([
      fetchCloudflareZone(cfToken, cfZone, windowSpec),
      fetchDocumentCacheAE(cfToken, cfAccount, windowSpec),
      fetchImageCacheAE(cfToken, cfAccount, windowSpec),
    ]);
    if (zoneRes.status === "fulfilled") zone = zoneRes.value;
    else warnings.push(`Cloudflare Zone GraphQL unavailable: ${zoneRes.reason?.message}`);
    if (aeRes.status === "fulfilled") documentCache = aeRes.value;
    else warnings.push(`Cloudflare AE unavailable: ${aeRes.reason?.message}`);
    if (imgRes.status === "fulfilled") imageCache = imgRes.value;
  } else {
    warnings.push("Cloudflare token not found (set CLOUDFLARE_ANALYTICS_TOKEN or connect VKE kubeconfig).");
  }

  let prometheus = null;
  try {
    prometheus = await fetchPrometheus(windowSpec);
  } catch (err) {
    warnings.push(`Prometheus unavailable: ${err.message}`);
  }

  let flaggr = null;
  try {
    flaggr = await fetchFlaggr(windowSpec);
    if (!flaggr) warnings.push("Flaggr RUM skipped (set FLAGGR_API_KEY to include /api/analytics/cache).");
  } catch (err) {
    warnings.push(`Flaggr RUM unavailable: ${err.message}`);
  }

  const liveProbes = args.liveProbe ? await runLiveProbes() : [];

  const report = {
    timestamp: new Date().toISOString(),
    window: windowSpec.label,
    zone,
    documentCache,
    imageCache,
    prometheus,
    flaggr,
    liveProbes,
    warnings,
  };
  report.slos = evaluateSlos(report);
  report.nextWins = rankNextWins(report);

  let diff = null;
  if (args.compare) {
    const baseline = JSON.parse(readFileSync(args.compare, "utf8"));
    diff = diffBaseline(report, baseline);
    report.diff = diff;
  }

  if (args.saveBaseline) {
    writeFileSync(args.saveBaseline, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }

  if (args.format === "json") {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatMarkdownReport(report, diff));
  }

  if (args.strict && !report.slos.ok) {
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  main().catch((err) => {
    console.error(`cache-perf-loop failed: ${err.message}`);
    process.exitCode = 1;
  });
}
