// Flaggr-gated Cloudflare Edge Origin Router for shorted.com.au
//
// Evaluates Flaggr flag `shorted-web-deephost-primary` locally (shared/deephost-choice.js) from
// a cached `/api/sdk/v1/flags` snapshot (L1 isolate + L2 Cloudflare PoP Cache
// API, 30s SWR) and routes matched requests to DeepHost on Omega VKE while
// keeping Vercel as the default origin and automatic failover target:
//
//   - Flag OFF (default) or DEEPHOST_WEB_ORIGIN unset -> straight to Vercel.
//   - Flag ON (targeted user, canary header/cookie, or % rollout):
//       1. Checks 3-failure / 30s circuit breaker.
//       2. Forwards to DEEPHOST_WEB_ORIGIN with X-Forwarded-Host: shorted.com.au.
//       3. Rewrites Location redirects from DEEPHOST_WEB_ORIGIN back to public origin.
//       4. Bridges x-nextjs-cache -> x-vercel-cache when absent so Cloudflare
//          HTML cache rules work identically across DeepHost and Vercel.
//       5. On network error, timeout, or infra 5xx (502/503/504/52x) for safe
//          GET/HEAD requests, transparently fails over to Vercel, trips the
//          circuit breaker after 3 consecutive failures, and reports the error
//          to Flaggr asynchronously.

export const WEB_DEEPHOST_FLAGGR_DEFAULT_URL = "https://flaggr.dev";
export const WEB_DEEPHOST_READ_TIMEOUT_MS = 8_000;
export const WEB_DEEPHOST_MUTATION_TIMEOUT_MS = 20_000;
export const WEB_DEEPHOST_BREAKER_THRESHOLD = 3;
export const WEB_DEEPHOST_BREAKER_COOLDOWN_MS = 30_000;
const EVAL_FLUSH_MS = 30_000;
const EVAL_FLUSH_THRESHOLD = 100;

const SAFE_RETRY_METHODS = new Set(["GET", "HEAD"]);
const INFRA_FAILOVER_STATUSES = new Set([502, 503, 504, 521, 522, 523, 524, 530]);
const NEXT_STATIC_PREFIX = "/_next/static/";

const localEvalCounts = new Map();
let localEvalLastFlush = 0;
const swrRefreshInflight = new Set();

const circuitBreaker = {
  failures: 0,
  openUntil: 0,
};

export function resetWebOriginRouterState() {
  resetDeepHostChoice();
  localEvalCounts.clear();
  localEvalLastFlush = 0;
  swrRefreshInflight.clear();
  circuitBreaker.failures = 0;
  circuitBreaker.openUntil = 0;
}

function safeWaitUntil(ctx, work) {
  if (!ctx || typeof ctx.waitUntil !== "function") return;
  try {
    const p = typeof work === "function" ? work() : work;
    if (p && typeof p.then === "function") {
      ctx.waitUntil(p.catch(() => {}));
    }
  } catch {
    // Background telemetry must never disrupt user traffic.
  }
}

function isFlaggrConfigured(env) {
  return Boolean(
    env &&
      typeof env.FLAGGR_API_KEY === "string" &&
      env.FLAGGR_API_KEY.trim().length > 0 &&
      typeof env.FLAGGR_SERVICE_ID === "string" &&
      env.FLAGGR_SERVICE_ID.trim().length > 0,
  );
}

function recordLocalEvaluation(env, apiUrl, serviceId, environment, flagKey, value, now, ctx) {
  const variant = value ? "true" : "false";
  const key = `${serviceId}|${environment}|${flagKey}|${variant}`;
  const existing = localEvalCounts.get(key);
  if (existing) {
    existing.count += 1;
  } else {
    localEvalCounts.set(key, { serviceId, environment, flagKey, variant, count: 1 });
  }
  if (localEvalLastFlush === 0) localEvalLastFlush = now;

  let buffered = 0;
  for (const entry of localEvalCounts.values()) buffered += entry.count;
  if ((now - localEvalLastFlush) < EVAL_FLUSH_MS && buffered < EVAL_FLUSH_THRESHOLD) return;
  if (!ctx?.waitUntil) return;

  const batch = [...localEvalCounts.values()];
  localEvalCounts.clear();
  localEvalLastFlush = now;

  const summaries = batch.map((item) => ({
    flagKey: item.flagKey,
    variant: item.variant,
    environment: item.environment,
    count: item.count,
    latencyP50: 0.05,
    latencyP99: 0.1,
  }));

  safeWaitUntil(
    ctx,
    fetch(`${apiUrl}/api/sdk/v1/evaluations`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.FLAGGR_API_KEY.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ serviceId, environment, summaries }),
    }).then((r) => r?.body?.cancel?.().catch(() => {})),
  );
}

function reportDeepHostFailureToFlaggr(env, flagKey, path, reason, ctx) {
  if (!isFlaggrConfigured(env) || !ctx?.waitUntil) return;
  const apiUrl = (env.FLAGGR_API_URL || WEB_DEEPHOST_FLAGGR_DEFAULT_URL).replace(/\/+$/, "");
  const serviceId = env.FLAGGR_SERVICE_ID.trim();
  const environment = (env.FLAGGR_ENVIRONMENT || "production").trim();
  safeWaitUntil(
    ctx,
    fetch(`${apiUrl}/api/sdk/v1/errors`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${env.FLAGGR_API_KEY.trim()}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        serviceId,
        environment,
        message: `DeepHost web origin failover: ${reason}`,
        errorType: "DeepHostOriginFailover",
        route: path,
        flags: { [flagKey]: true },
        timestamp: new Date().toISOString(),
      }),
    }).then((r) => r?.body?.cancel?.().catch(() => {})),
  );
}

export { extractWebEvalContext, verifyFlaggrTargetCookie };

/** Whether DeepHost serves this request, counted for Flaggr. shared/deephost-choice.js decides. */
export async function resolveDeepHostPrimaryEnabled(env, request, now = Date.now(), ctx = null) {
  const { enabled, flagKey, service } = await deepHostChoice(env, request, ctx, now);
  if (service) {
    recordLocalEvaluation(env, service.apiUrl, service.serviceId, service.environment, flagKey, enabled, now, ctx);
  }
  return { enabled, flagKey };
}

function appendServerTiming(headers, metric) {
  const prev = headers.get("server-timing");
  headers.set("server-timing", prev ? `${prev}, ${metric}` : metric);
}

function decorateResponse(response, originLabel, flagKey, flagValue, startedMs, publicOrigin, deephostOrigin) {
  const headers = new Headers(response.headers);

  // Rewrite redirects pointing at the DeepHost origin back to the public hostname.
  const location = headers.get("location");
  if (location && deephostOrigin && location.startsWith(deephostOrigin)) {
    headers.set("location", publicOrigin + location.slice(deephostOrigin.length));
  }

  // Bridge Next.js standalone `x-nextjs-cache` to `x-vercel-cache` when absent
  // so Cloudflare HTML cache rules & observability see identical contract headers.
  if (!headers.has("x-vercel-cache") && headers.has("x-nextjs-cache")) {
    headers.set("x-vercel-cache", headers.get("x-nextjs-cache"));
  }

  headers.set("x-shorted-web-origin", originLabel);
  if (flagKey) {
    headers.set("x-flaggr-flags", `${flagKey}=${flagValue ? "true" : "false"}`);
  }
  const dur = Math.max(0, Date.now() - startedMs);
  appendServerTiming(headers, `web;desc="${originLabel}";dur=${dur}`);

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

function recordDeepHostFailure(now) {
  circuitBreaker.failures += 1;
  if (circuitBreaker.failures >= WEB_DEEPHOST_BREAKER_THRESHOLD) {
    circuitBreaker.openUntil = now + WEB_DEEPHOST_BREAKER_COOLDOWN_MS;
  }
}

function recordDeepHostSuccess() {
  circuitBreaker.failures = 0;
  circuitBreaker.openUntil = 0;
}

const STATIC_IMMUTABLE_PATH_RE = /^\/(?:_next\/static\/|assets\/|housing-banners\/|favicon\.|icon-\d+\.png$|logo(?:-small)?\.png$|manifest\.json$|robots\.txt$|sitemap.*\.xml$)/i;
const OG_CARD_PATH_RE = /\/(?:opengraph-image|twitter-image)$/;
const TRACKING_QUERY_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "fbclid",
  "gclid",
]);

function onlyTrackingQueryParams(searchParams) {
  for (const name of searchParams.keys()) {
    if (!TRACKING_QUERY_PARAMS.has(name)) return false;
  }
  return true;
}
const PUBLISHED_DOC_MARKERS = new Set(["public-stock-isr-v1", "public-isr-v1"]);
const PUBLISHED_CACHE_STATES = new Set(["HIT", "REVALIDATED", "PRERENDER", "MISS", "STALE"]);
const STALE_EDGE_TTL_CAP_SEC = 60;
const PROACTIVE_REFRESH_MAX_LEAD_MS = 120_000;
const PUBLIC_OR_SMAXAGE_RE = /(?:^|,)\s*(?:public|s-maxage=[1-9]\d*)\b/i;
const UNCACHEABLE_HTML_BODY_RE = /data-isr-shell="empty"|__CF\$cv\$?params|\/cdn-cgi\/challenge-platform|\snonce=["']/i;
const MAX_EDGE_HTML_BYTES = 4 * 1024 * 1024;

function isCacheableDeepHostHtmlBody(html) {
  return html.includes("</html>") && !UNCACHEABLE_HTML_BODY_RE.test(html);
}

async function storeDeepHostHtmlInPopCache(popCache, cachePolicy, decorated, now = Date.now()) {
  const storeHeaders = new Headers(decorated.headers);
  let edgeTtl = resolveOriginEdgeTtl(decorated, cachePolicy.ttlSec);
  const originCacheState = decorated.headers.get("x-nextjs-cache") ?? decorated.headers.get("x-vercel-cache") ?? "";
  if (originCacheState === "STALE") {
    edgeTtl = Math.min(edgeTtl, STALE_EDGE_TTL_CAP_SEC);
  }
  storeHeaders.set("cache-control", `public, max-age=${edgeTtl}`);
  const leadMs = Math.min(PROACTIVE_REFRESH_MAX_LEAD_MS, Math.floor((edgeTtl * 1000) / 10));
  if (leadMs >= 10_000) {
    storeHeaders.set("x-dh-refresh-after", String(now + edgeTtl * 1000 - leadMs));
  }
  storeHeaders.delete("vary");
  // Drop the fill's server-timing so subsequent PoP hits report only their own hit latency.
  storeHeaders.delete("server-timing");
  const buf = await decorated.arrayBuffer();
  if (buf.byteLength > MAX_EDGE_HTML_BYTES) return;
  const html = new TextDecoder().decode(buf);
  if (!isCacheableDeepHostHtmlBody(html)) return;
  await popCache.put(
    cachePolicy.cacheKeyUrl,
    new Response(buf, { status: decorated.status, headers: storeHeaders }),
  );
}

function maybeScheduleProactiveHtmlRefresh(ctx, popCache, cachePolicy, cached, upstreamUrl, publicOrigin, deephostOrigin, flagKey, now) {
  if (cachePolicy.kind !== "html" || !ctx?.waitUntil) return;
  if (circuitBreaker.openUntil > now) return;
  const refreshAfter = Number(cached.headers.get("x-dh-refresh-after") ?? 0);
  if (!Number.isFinite(refreshAfter) || refreshAfter <= 0 || now < refreshAfter) return;
  if (swrRefreshInflight.has(cachePolicy.cacheKeyUrl)) return;
  swrRefreshInflight.add(cachePolicy.cacheKeyUrl);
  safeWaitUntil(
    ctx,
    (async () => {
      try {
        const parsedPublic = new URL(publicOrigin);
        const resp = await fetch(upstreamUrl, {
          method: "GET",
          headers: {
            accept: "text/html,application/xhtml+xml,*/*;q=0.8",
            "user-agent": "Shorted-EdgeRefresh/1.0",
            "x-forwarded-host": parsedPublic.host,
            "x-forwarded-proto": parsedPublic.protocol.replace(":", ""),
          },
          redirect: "manual",
          signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
            ? AbortSignal.timeout(WEB_DEEPHOST_READ_TIMEOUT_MS)
            : undefined,
        });
        if (!resp.ok) {
          resp.body?.cancel?.().catch(() => {});
          return;
        }
        const decorated = decorateResponse(resp, "deephost", flagKey, true, now, publicOrigin, deephostOrigin);
        if (!isCacheableDeepHostResponse(decorated, cachePolicy)) {
          decorated.body?.cancel?.().catch(() => {});
          return;
        }
        await storeDeepHostHtmlInPopCache(popCache, cachePolicy, decorated, Date.now());
      } finally {
        swrRefreshInflight.delete(cachePolicy.cacheKeyUrl);
      }
    })(),
  );
}

const REVALIDATE_PATHNAME = "/api/revalidate";

export function buildRevalidateMirrorUrl(url, targetOrigin) {
  const mirrorUrl = new URL(`${url.pathname}${url.search}`, targetOrigin);
  const flushRaw = mirrorUrl.searchParams.get("flush");
  if (flushRaw !== null) {
    const flushTargets = flushRaw.split(",").map((s) => s.trim()).filter(Boolean);
    if (flushTargets.includes("shorts")) {
      const existingTags = (mirrorUrl.searchParams.get("tag") || "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (!existingTags.includes("shorts-data")) {
        existingTags.push("shorts-data");
        mirrorUrl.searchParams.set("tag", existingTags.join(","));
      }
    }
    // Primary origin already flushed shared Upstash Redis; strip `flush` so we
    // don't double-bill Upstash SCAN commands while still invalidating Next.js ISR.
    mirrorUrl.searchParams.delete("flush");
  }
  const hasTagOrPath =
    Boolean((mirrorUrl.searchParams.get("tag") || "").trim()) ||
    Boolean((mirrorUrl.searchParams.get("path") || "").trim());
  return { mirrorUrl: mirrorUrl.toString(), hasTagOrPath };
}

function mirrorRevalidateAndPurgeEdge(ctx, mirrorReq, url, deephostOrigin, mirrorToDeepHost, popCache) {
  safeWaitUntil(ctx, async () => {
    // 1. Evict any explicit paths from the DeepHost edge PoP cache so stale
    //    published HTML is immediately cleared on on-demand revalidation.
    if (popCache) {
      const paths = (url.searchParams.get("path") || "")
        .split(",")
        .map((s) => s.trim())
        .filter((p) => p.startsWith("/") && !p.includes("["));
      await Promise.allSettled(
        paths.map((p) => popCache.delete?.(`https://shorted-deephost-edge.internal${p}`)),
      );
    }

    // 2. Mirror Next.js ISR invalidation to the secondary origin.
    const bodyText = mirrorReq.body !== null ? await mirrorReq.text().catch(() => "") : "";
    const targetOrigin = mirrorToDeepHost ? deephostOrigin : url.origin;
    const { mirrorUrl, hasTagOrPath } = buildRevalidateMirrorUrl(url, targetOrigin);
    if (!hasTagOrPath && bodyText.trim() === "") return;

    const headers = new Headers(mirrorReq.headers);
    if (mirrorToDeepHost) {
      headers.set("x-forwarded-host", url.host);
      headers.set("x-forwarded-proto", url.protocol.replace(":", ""));
      headers.delete("host");
    }
    const init = {
      method: "POST",
      headers,
      redirect: "manual",
      signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? AbortSignal.timeout(WEB_DEEPHOST_READ_TIMEOUT_MS)
        : undefined,
    };
    if (bodyText !== "") init.body = bodyText;
    const resp = await fetch(mirrorUrl, init);
    resp?.body?.cancel?.().catch(() => {});
  });
}

function resolveOriginEdgeTtl(response, fallbackTtlSec) {
  const cc = response.headers.get("cache-control") ?? "";
  let ttl = fallbackTtlSec;
  for (const directive of cc.split(",")) {
    const [key, raw] = directive.trim().toLowerCase().split("=");
    if (key === "s-maxage" && /^\d+$/.test(raw ?? "")) {
      const parsed = Number(raw);
      if (parsed > 0) ttl = Math.min(ttl, parsed);
    }
  }
  return Math.max(30, ttl);
}

function onlyCloudflareCookies(cookieHeader) {
  if (!cookieHeader) return true;
  return cookieHeader
    .split(";")
    .every((pair) => /^(?:__cf_bm|cf_clearance|shorted_web_canary)=[A-Za-z0-9._~+/=-]+$/.test(pair.trim()));
}

function negotiatedImageFormat(acceptHeader) {
  const accept = (acceptHeader ?? "").toLowerCase();
  if (accept.includes("image/avif")) return "avif";
  if (accept.includes("image/webp")) return "webp";
  return "orig";
}

function classifyEdgeCachePolicy(request, url) {
  if (request.method !== "GET") return null;
  const h = request.headers;
  if (h.has("authorization") || h.has("proxy-authorization") || h.has("range")) return null;
  if (/(?:^|,)\s*no-store\b/i.test(h.get("cache-control") ?? "")) return null;

  // Public, auth-independent assets & media: safe to serve from PoP cache for
  // both anonymous and signed-in visitors (isCacheableDeepHostResponse still
  // rejects any response carrying Set-Cookie or private/no-store Cache-Control).
  if (STATIC_IMMUTABLE_PATH_RE.test(url.pathname)) {
    return { kind: "static", ttlSec: 31536000, cacheKeyUrl: `https://shorted-deephost-edge.internal${url.pathname}${url.search}` };
  }
  if (url.pathname === "/_next/image" && url.search !== "") {
    const fmt = negotiatedImageFormat(h.get("accept"));
    return {
      kind: "image",
      ttlSec: 86400,
      cacheKeyUrl: `https://shorted-deephost-edge.internal${url.pathname}${url.search}&_dh_fmt=${fmt}`,
    };
  }
  if (OG_CARD_PATH_RE.test(url.pathname)) {
    return { kind: "og", ttlSec: 86400, cacheKeyUrl: `https://shorted-deephost-edge.internal${url.pathname}${url.search}` };
  }

  if (!onlyCloudflareCookies(h.get("cookie") || "")) return null;
  if (h.has("rsc") || h.has("next-action") || url.searchParams.has("_rsc")) return null;

  if (
    !url.pathname.startsWith("/api/") &&
    !url.pathname.startsWith("/_next/") &&
    (url.search === "" || onlyTrackingQueryParams(url.searchParams))
  ) {
    return { kind: "html", ttlSec: 21600, cacheKeyUrl: `https://shorted-deephost-edge.internal${url.pathname}` };
  }
  return null;
}

function isCacheableDeepHostResponse(response, policy) {
  if (!policy || response.status !== 200) return false;
  const h = response.headers;
  if (h.has("set-cookie") || h.has("cf-mitigated") || h.has("content-range")) return false;
  const cc = h.get("cache-control") ?? "";
  // The CDN headers count too, as in public-documents.js. The web app marks a page that only
  // some visitors get (a flagged look at a shared URL) with Cloudflare-CDN-Cache-Control:
  // no-store and leaves Cache-Control alone. This cache is keyed by path and holds for hours.
  if (["cache-control", "cdn-cache-control", "cloudflare-cdn-cache-control"]
    .some((name) => /(?:private|no-store|no-cache)/i.test(h.get(name) ?? ""))) return false;

  if (policy.kind === "static") {
    return /(?:public|immutable|max-age=[1-9])/i.test(cc);
  }
  if (policy.kind === "image") {
    const ct = (h.get("content-type") ?? "").toLowerCase();
    return ct.startsWith("image/") && /(?:public|max-age=[1-9])/i.test(cc);
  }
  if (policy.kind === "og") {
    const ct = (h.get("content-type") ?? "").toLowerCase();
    return (ct.startsWith("image/jpeg") || ct.startsWith("image/png")) && /public/i.test(cc);
  }
  if (policy.kind === "html") {
    const ct = (h.get("content-type") ?? "").toLowerCase();
    const docHeader = h.get("x-shorted-document") ?? "";
    const cacheState = h.get("x-vercel-cache") ?? h.get("x-nextjs-cache") ?? "";
    return ct.startsWith("text/html") &&
      PUBLISHED_DOC_MARKERS.has(docHeader) &&
      PUBLISHED_CACHE_STATES.has(cacheState) &&
      PUBLIC_OR_SMAXAGE_RE.test(cc) &&
      !/nonce-/i.test(h.get("content-security-policy") ?? "");
  }
  return false;
}

export default {
  async fetch(request, env, ctx) {
    const started = Date.now();
    const url = new URL(request.url);
    const deephostOrigin = typeof env?.DEEPHOST_WEB_ORIGIN === "string"
      ? env.DEEPHOST_WEB_ORIGIN.trim().replace(/\/+$/, "")
      : "";

    const { enabled, flagKey } = await resolveDeepHostPrimaryEnabled(env, request, started, ctx);
    const isNextStaticAsset = SAFE_RETRY_METHODS.has(request.method.toUpperCase()) && url.pathname.startsWith(NEXT_STATIC_PREFIX);
    const isRevalidatePost = request.method.toUpperCase() === "POST" && url.pathname === REVALIDATE_PATHNAME;
    const mirrorReq = isRevalidatePost && deephostOrigin ? request.clone() : null;
    const globalPopCache = typeof caches !== "undefined" && caches?.default ? caches.default : null;

    if (!enabled || !deephostOrigin) {
      const vercelResp = await fetch(request);
      if (mirrorReq) {
        if (vercelResp.status >= 200 && vercelResp.status < 300 && circuitBreaker.openUntil <= started) {
          mirrorRevalidateAndPurgeEdge(ctx, mirrorReq, url, deephostOrigin, true, globalPopCache);
        } else {
          mirrorReq.body?.cancel?.().catch(() => {});
        }
      }
      // Symmetric immutable static chunk fallback: if a visitor's browser holds
      // DeepHost HTML right after a kill-switch or canary toggle, a 404 on
      // /_next/static/* from Vercel transparently resolves from DeepHost.
      if (isNextStaticAsset && vercelResp.status === 404 && deephostOrigin && circuitBreaker.openUntil <= started) {
        try {
          const dhAssetResp = await fetch(`${deephostOrigin}${url.pathname}${url.search}`, {
            method: request.method,
            redirect: "manual",
            signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
              ? AbortSignal.timeout(WEB_DEEPHOST_READ_TIMEOUT_MS)
              : undefined,
          });
          if (dhAssetResp.status === 200) {
            vercelResp.body?.cancel?.().catch(() => {});
            return decorateResponse(dhAssetResp, "deephost-asset-fallback", flagKey, false, started, url.origin, deephostOrigin);
          }
          dhAssetResp.body?.cancel?.().catch(() => {});
        } catch {
          // Keep original Vercel 404 if DeepHost fallback fails.
        }
      }
      return decorateResponse(vercelResp, "vercel", flagKey, false, started, url.origin, "");
    }

    // Circuit breaker open -> skip DeepHost until cooldown elapses.
    if (circuitBreaker.openUntil > started) {
      mirrorReq?.body?.cancel?.().catch(() => {});
      const vercelResp = await fetch(request);
      return decorateResponse(vercelResp, "vercel-circuit-open", flagKey, true, started, url.origin, "");
    }

    // Preserve Cloudflare PoP edge caching on DeepHost cross-zone traffic so
    // static chunks, OG cards, and published anonymous ISR HTML stay <15ms.
    const cachePolicy = classifyEdgeCachePolicy(request, url);
    const popCache = cachePolicy && typeof caches !== "undefined" && caches?.default ? caches.default : null;
    if (popCache && cachePolicy) {
      try {
        const cached = await popCache.match(cachePolicy.cacheKeyUrl);
        if (cached) {
          maybeScheduleProactiveHtmlRefresh(
            ctx,
            popCache,
            cachePolicy,
            cached,
            `${deephostOrigin}${url.pathname}`,
            url.origin,
            deephostOrigin,
            flagKey,
            started,
          );
          const hitResp = decorateResponse(cached, "deephost-edge-hit", flagKey, true, started, url.origin, deephostOrigin);
          hitResp.headers.delete("x-dh-refresh-after");
          if (cachePolicy.kind === "image") {
            hitResp.headers.set("vary", "Accept");
          }
          return hitResp;
        }
      } catch {
        // Cache API read failure must never block origin fetch.
      }
    }

    const upstreamUrl = `${deephostOrigin}${url.pathname}${url.search}`;
    const upstreamHeaders = new Headers(request.headers);
    upstreamHeaders.set("x-forwarded-host", url.host);
    upstreamHeaders.set("x-forwarded-proto", url.protocol.replace(":", ""));
    upstreamHeaders.delete("host");

    const isSafeRetry = SAFE_RETRY_METHODS.has(request.method.toUpperCase());
    const timeoutMs = isSafeRetry ? WEB_DEEPHOST_READ_TIMEOUT_MS : WEB_DEEPHOST_MUTATION_TIMEOUT_MS;

    const upstreamInit = {
      method: request.method,
      headers: upstreamHeaders,
      redirect: "manual",
      signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
        ? AbortSignal.timeout(timeoutMs)
        : undefined,
    };
    if (cachePolicy && (cachePolicy.kind === "static" || cachePolicy.kind === "og")) {
      upstreamInit.cf = {
        cacheEverything: true,
        // Never cache 404 on content-hashed static assets so cross-build fallback works immediately.
        cacheTtlByStatus: { "200-299": cachePolicy.ttlSec, "404": 0, "500-599": 0 },
      };
    }
    if (!isSafeRetry && request.body !== null) {
      upstreamInit.body = request.body;
    }

    try {
      const dhResp = await fetch(upstreamUrl, upstreamInit);
      // Cross-build immutable static asset fallback: when dual-origin HTML
      // (e.g. cached Vercel HTML during canary or rolling deploys) references a
      // content-hashed /_next/static/* chunk missing on DeepHost, transparently
      // serve it from Vercel without tripping the circuit breaker.
      if (isNextStaticAsset && dhResp.status === 404) {
        dhResp.body?.cancel?.().catch(() => {});
        const vercelAssetResp = await fetch(request);
        const decoratedAsset = decorateResponse(vercelAssetResp, "vercel-asset-fallback", flagKey, true, started, url.origin, "");
        if (popCache && cachePolicy && isCacheableDeepHostResponse(decoratedAsset, cachePolicy)) {
          const toStore = decoratedAsset.clone();
          const storeHeaders = new Headers(toStore.headers);
          storeHeaders.set("cache-control", `public, max-age=${cachePolicy.ttlSec}`);
          storeHeaders.delete("vary");
          storeHeaders.delete("server-timing");
          safeWaitUntil(
            ctx,
            popCache.put(
              cachePolicy.cacheKeyUrl,
              new Response(toStore.body, { status: toStore.status, headers: storeHeaders }),
            ),
          );
        }
        return decoratedAsset;
      }
      const isPublic500 = dhResp.status === 500 && isSafeRetry && !url.pathname.startsWith("/api/");
      if (INFRA_FAILOVER_STATUSES.has(dhResp.status) || isPublic500) {
        recordDeepHostFailure(Date.now());
        reportDeepHostFailureToFlaggr(env, flagKey, url.pathname, `HTTP ${dhResp.status}`, ctx);
        if (isSafeRetry) {
          dhResp.body?.cancel?.().catch(() => {});
          const fallbackResp = await fetch(request);
          return decorateResponse(fallbackResp, "vercel-fallback", flagKey, true, started, url.origin, "");
        }
        return decorateResponse(dhResp, "deephost-5xx", flagKey, true, started, url.origin, deephostOrigin);
      }

      recordDeepHostSuccess();
      if (mirrorReq) {
        if (dhResp.status >= 200 && dhResp.status < 300) {
          mirrorRevalidateAndPurgeEdge(ctx, mirrorReq, url, deephostOrigin, false, globalPopCache);
        } else {
          mirrorReq.body?.cancel?.().catch(() => {});
        }
      }
      const decorated = decorateResponse(dhResp, "deephost", flagKey, true, started, url.origin, deephostOrigin);

      if (popCache && cachePolicy && isCacheableDeepHostResponse(decorated, cachePolicy)) {
        const toStore = decorated.clone();
        if (cachePolicy.kind === "html") {
          safeWaitUntil(
            ctx,
            storeDeepHostHtmlInPopCache(popCache, cachePolicy, toStore, started),
          );
        } else {
          const storeHeaders = new Headers(toStore.headers);
          storeHeaders.set("cache-control", `public, max-age=${cachePolicy.ttlSec}`);
          storeHeaders.delete("vary");
          // Drop the fill's server-timing so subsequent PoP hits report only their own hit latency.
          storeHeaders.delete("server-timing");
          safeWaitUntil(
            ctx,
            popCache.put(
              cachePolicy.cacheKeyUrl,
              new Response(toStore.body, { status: toStore.status, headers: storeHeaders }),
            ),
          );
        }
      }

      return decorated;
    } catch (err) {
      mirrorReq?.body?.cancel?.().catch(() => {});
      recordDeepHostFailure(Date.now());
      const msg = err instanceof Error ? err.message : String(err);
      reportDeepHostFailureToFlaggr(env, flagKey, url.pathname, msg, ctx);
      if (isSafeRetry) {
        const fallbackResp = await fetch(request);
        return decorateResponse(fallbackResp, "vercel-fallback", flagKey, true, started, url.origin, "");
      }
      return new Response("Bad Gateway", {
        status: 502,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "x-shorted-web-origin": "deephost-error",
          "x-flaggr-flags": `${flagKey}=true`,
        },
      });
    }
  },
};

// >>> shared flag code: written by `node scripts/flags.mjs sync`. Do not edit it here.
// From web/src/@/lib/flags/evaluate.ts
const FLAG_OPERATORS = [
  "equals",
  "not_equals",
  "in",
  "not_in",
  "contains",
  "starts_with",
  "ends_with",
];

/** Flaggr's hash: `h * 31 + code point`, in 32 bits. */
function flagHash(input) {
  let hash = 0;
  for (const char of input) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) | 0;
  return Math.abs(hash);
}

/** An email reads the same in any letter case. Anything else is compared as written. */
function foldEmail(value) {
  return value.includes("@") ? value.toLowerCase() : value;
}

function flagVisitorNames(visitor) {
  return [visitor.targetingKey, visitor.userId, visitor.email]
    .filter((name) => !!name)
    .map(foldEmail);
}

function flagConditionMet(condition, visitor) {
  const property = condition.property ?? "";
  const fold = property === "email" ? (text) => text.toLowerCase() : foldEmail;
  const expected = fold(String(condition.value));
  const list = Array.isArray(condition.value) ? condition.value.map((v) => fold(String(v))) : [];
  const found = Object.prototype.hasOwnProperty.call(visitor, property)
    ? visitor[property]
    : undefined;
  const actual = found ? fold(found) : undefined;
  const names = property === "targetingKey" ? flagVisitorNames(visitor) : actual ? [actual] : [];
  switch (condition.operator) {
    case "equals":
      return names.includes(expected);
    case "not_equals":
      return !names.includes(expected);
    case "in":
      return names.some((name) => list.includes(name));
    case "not_in":
      return (
        names.length > 0 &&
        Array.isArray(condition.value) &&
        !names.some((name) => list.includes(name))
      );
    case "contains":
      return typeof condition.value === "string" && !!actual?.includes(expected);
    case "starts_with":
      return typeof condition.value === "string" && !!actual?.startsWith(expected);
    case "ends_with":
      return typeof condition.value === "string" && !!actual?.endsWith(expected);
    default:
      return false;
  }
}

function flagRuleMatches(rule, visitor) {
  const groups = Array.isArray(rule.groups) ? rule.groups : [];
  const conditions = Array.isArray(rule.conditions) ? rule.conditions : [];
  const all = [...conditions, ...groups.flatMap((group) => group?.conditions ?? [])];
  if (rule.schedule || all.some((one) => !FLAG_OPERATORS.includes(one?.operator ?? ""))) {
    return false;
  }
  const met = (condition) =>
    condition !== null && flagConditionMet(condition, visitor);
  if (groups.length > 0) {
    const groupMet = (group) => {
      const inner = group?.conditions ?? [];
      return inner.length > 0 && inner.every(met);
    };
    return rule.groupOperator === "and" ? groups.every(groupMet) : groups.some(groupMet);
  }
  // A rule with no conditions is Flaggr's way of saying "everyone".
  if (conditions.length === 0) return true;
  return rule.conditionOperator === "or" ? conditions.some(met) : conditions.every(met);
}

/**
 * The flag's answer for this visitor. `fallback` is what an unknown flag, or one with no
 * boolean default, answers: leave it `false` unless the safe side of the flag is on.
 */
function evaluateFlag(
  flag,
  visitor = {},
  fallback = false,
) {
  if (!flag || typeof flag !== "object") return { value: fallback, reason: "missing" };
  const byDefault = typeof flag.defaultValue === "boolean" ? flag.defaultValue : fallback;
  if (flag.enabled !== true) return { value: byDefault, reason: "disabled" };

  const names = flagVisitorNames(visitor);
  const overrides = (Array.isArray(flag.overrides) ? flag.overrides : [])
    .filter((override) => !!override)
    .sort((a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0));
  for (const { identifiers, value } of overrides) {
    if (!Array.isArray(identifiers)) continue;
    if (identifiers.some((id) => names.includes(foldEmail(String(id))))) {
      return { value: value === true, reason: "override" };
    }
  }

  const targetingKey = visitor.targetingKey ?? visitor.userId ?? visitor.email;
  for (const rule of Array.isArray(flag.targeting) ? flag.targeting : []) {
    if (!rule || typeof rule !== "object" || !flagRuleMatches(rule, visitor)) continue;
    const share = rule.rolloutPercentage;
    if (typeof share === "number" && share < 100) {
      // Without a key there is no share to be in.
      if (!targetingKey) continue;
      if (flagHash(`${flag.key}:rollout:${targetingKey}`) % 100 >= share) continue;
    }
    return { value: rule.value == null ? byDefault : rule.value === true, reason: "targeting" };
  }
  return { value: byDefault, reason: "default" };
}

// From services/edge-worker/shared/deephost-choice.js
const DEEPHOST_FLAG_KEY = "shorted-web-deephost-primary";
const DEEPHOST_FLAG_FRESH_MS = 10_000;
// AGENTS.md caps this at 30 s, so that turning the flag off reaches everyone that soon.
const DEEPHOST_FLAG_MAX_STALE_MS = 30_000;
const DEEPHOST_FLAG_TIMEOUT_MS = 1_000;
const TARGET_COOKIE_RE = /(?:^|;\s*)shorted_flaggr_target=([^;]+)/;
const WEB_CANARY_COOKIE_RE = /(?:^|;\s*)shorted_web_canary=([^;]+)/i;
const WEB_SESSION_COOKIE_RE =
  /(?:^|;\s*)(?:__(?:Secure|Host)-)?(?:next-auth|authjs)\.session-token(?:\.\d+)?=([^;]+)/i;

const deepHostSnapshots = new Map();
const deepHostRefreshUntil = new Map();

function resetDeepHostChoice() {
  deepHostSnapshots.clear();
  deepHostRefreshUntil.clear();
}

function base64UrlBytes(text) {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "="));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

/** Who the signed cookie from auth-session.js says is signed in, or null when it cannot be trusted. */
async function verifyFlaggrTargetCookie(cookieHeader, secret, nowSec = Math.floor(Date.now() / 1000)) {
  const [version, payload, signature, ...rest] =
    TARGET_COOKIE_RE.exec(cookieHeader || "")?.[1].trim().split(".") ?? [];
  if (!secret || version !== "v1" || !payload || !signature || rest.length > 0) return null;
  try {
    const encoder = new TextEncoder();
    const algorithm = { name: "HMAC", hash: "SHA-256" };
    const key = await crypto.subtle.importKey("raw", encoder.encode(secret), algorithm, false, ["verify"]);
    const signed = encoder.encode(`${version}.${payload}`);
    if (!(await crypto.subtle.verify("HMAC", key, base64UrlBytes(signature), signed))) return null;
    const claims = JSON.parse(new TextDecoder().decode(base64UrlBytes(payload)));
    if (typeof claims?.exp !== "number" || claims.exp < nowSec) return null;
    const email = typeof claims.e === "string" ? claims.e.trim().toLowerCase() : "";
    const userId = typeof claims.u === "string" ? claims.u.trim() : "";
    return email || userId ? { email, userId } : null;
  } catch {
    return null;
  }
}

/** For choosing an origin only, never for access: the signature is not checked. */
function unverifiedClaims(authorization) {
  if (!/^Bearer\s+/i.test(authorization)) return {};
  try {
    const parts = authorization.replace(/^Bearer\s+/i, "").trim().split(".");
    const claims = parts.length === 3 ? JSON.parse(new TextDecoder().decode(base64UrlBytes(parts[1]))) : null;
    return claims && typeof claims === "object" ? claims : {};
  } catch {
    return {};
  }
}

function shortHash(input) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16);
}

function decodedCookie(match) {
  try {
    return match ? decodeURIComponent(match[1]).trim() : "";
  } catch {
    return "";
  }
}

/**
 * Who a request is from, as far as the edge can tell. The targeting key falls back to the
 * session, then the address, so that a share of visitors takes in signed-out ones and gives
 * each the same answer for a page and for its files.
 */
function extractWebEvalContext(request, verified = null) {
  const header = (name) => request.headers.get(name)?.trim() || "";
  const cookie = header("cookie");
  const canaryTarget = header("x-shorted-canary-target") || decodedCookie(WEB_CANARY_COOKIE_RE.exec(cookie));
  const claims = unverifiedClaims(header("authorization"));
  const text = (value) => (typeof value === "string" ? value : "");
  const userId = text(claims.sub) || text(claims.user_id) || verified?.userId || "";
  const email = text(claims.email) || verified?.email || "";
  const session = WEB_SESSION_COOKIE_RE.exec(cookie)?.[1];
  const address = header("cf-connecting-ip");
  const targetingKey =
    canaryTarget || verified?.email || verified?.userId || userId || email ||
    (session && `sess:${shortHash(session)}`) || (address && `ip:${shortHash(address)}`) || undefined;
  return { targetingKey, userId, email, canaryTarget, path: new URL(request.url).pathname, country: header("cf-ipcountry") };
}

async function deepHostFlags(env, service, now, ctx) {
  const query = `serviceId=${encodeURIComponent(service.serviceId)}&environment=${encodeURIComponent(service.environment)}`;
  const snapshotKey = `${service.apiUrl}|${query}`;
  const freshMs = Number(env.WEB_DEEPHOST_FLAGGR_TTL_MS) || DEEPHOST_FLAG_FRESH_MS;
  const timeoutMs = Number(env.WEB_DEEPHOST_FLAGGR_TIMEOUT_MS) || DEEPHOST_FLAG_TIMEOUT_MS;
  const age = (snapshot) => (snapshot ? now - snapshot.fetchedAt : Infinity);

  let held = deepHostSnapshots.get(snapshotKey);
  if (age(held) < freshMs) return held.flags;

  // The three Workers share this copy in each Cloudflare location.
  const shared = globalThis.caches?.default;
  const sharedUrl = `https://flaggr-web-snapshot.internal/sdk/v1/flags?${query}`;
  if (!held && shared) {
    try {
      const stored = await (await shared.match(sharedUrl))?.json();
      if (stored?.flags && typeof stored.fetchedAt === "number") {
        held = stored;
        deepHostSnapshots.set(snapshotKey, held);
        if (age(held) < freshMs) return held.flags;
      }
    } catch {
      // No shared copy: ask Flaggr.
    }
  }

  const refresh = async () => {
    try {
      const response = await fetch(`${service.apiUrl}/api/sdk/v1/flags?${query}`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${service.apiKey}`,
          Accept: "application/json",
          ...(held?.etag ? { "If-None-Match": held.etag } : {}),
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
      let flags = held?.flags;
      if (response.ok) {
        const body = await response.json();
        if (!Array.isArray(body?.flags)) return null;
        flags = Object.fromEntries(body.flags.filter((flag) => typeof flag?.key === "string").map((flag) => [flag.key, flag]));
      } else {
        response.body?.cancel?.().catch(() => {});
        if (response.status !== 304 || !flags) return null;
      }
      const fresh = { flags, etag: response.headers.get("etag") ?? held?.etag ?? null, fetchedAt: Date.now() };
      deepHostSnapshots.set(snapshotKey, fresh);
      try {
        await shared?.put(sharedUrl, new Response(JSON.stringify(fresh), {
          headers: { "content-type": "application/json", "cache-control": `public, max-age=${DEEPHOST_FLAG_MAX_STALE_MS / 1000}` },
        }));
      } catch {
        // This location's other Workers will ask Flaggr themselves.
      }
      return fresh;
    } catch {
      return null;
    } finally {
      deepHostRefreshUntil.delete(snapshotKey);
    }
  };

  if (age(held) < DEEPHOST_FLAG_MAX_STALE_MS && typeof ctx?.waitUntil === "function") {
    if ((deepHostRefreshUntil.get(snapshotKey) ?? 0) <= now) {
      deepHostRefreshUntil.set(snapshotKey, now + Math.max(timeoutMs + 1_000, 5_000));
      try {
        ctx.waitUntil(refresh());
      } catch {
        // The held answer still stands.
      }
    }
    return held.flags;
  }
  const fresh = await refresh();
  return fresh?.flags ?? (age(held) < DEEPHOST_FLAG_MAX_STALE_MS ? held.flags : null);
}

/**
 * `origin` is DeepHost's address when this Worker has one, and `enabled` whether to use it.
 * Pass `null` as the request for a copy that every visitor will share: it must not depend on
 * who happened to ask first. `service` is set when the answer came from Flaggr.
 */
async function deepHostChoice(env, request, ctx, now = Date.now()) {
  const setting = (name, otherwise = "") => (typeof env?.[name] === "string" && env[name].trim()) || otherwise;
  const origin = setting("DEEPHOST_WEB_ORIGIN").replace(/\/+$/, "");
  const flagKey = setting("WEB_DEEPHOST_FLAGGR_KEY", DEEPHOST_FLAG_KEY);
  if (!origin) return { origin, flagKey, enabled: false };

  const service = {
    apiKey: setting("FLAGGR_API_KEY"),
    serviceId: setting("FLAGGR_SERVICE_ID"),
    environment: setting("FLAGGR_ENVIRONMENT", "production"),
    apiUrl: setting("FLAGGR_API_URL", "https://flaggr.dev").replace(/\/+$/, ""),
  };
  if (!service.apiKey || !service.serviceId) {
    return { origin, flagKey, enabled: setting("WEB_DEEPHOST_PRIMARY_ENABLED").toLowerCase() === "true" };
  }
  const flag = (await deepHostFlags(env, service, now, ctx))?.[flagKey];
  if (!flag) return { origin, flagKey, enabled: false };
  let visitor = {};
  if (request) {
    const cookie = request.headers.get("cookie");
    visitor = extractWebEvalContext(request, await verifyFlaggrTargetCookie(cookie, service.apiKey, Math.floor(now / 1000)));
  }
  return { origin, flagKey, enabled: evaluateFlag(flag, visitor).value, service };
}
// <<< shared flag code
