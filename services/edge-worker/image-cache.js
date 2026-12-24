// Format-partitioned edge cache Worker for Next.js /_next/image responses.
//
// Why a Worker instead of Cache Rules alone:
//   1. Cloudflare Free Cache Rules cannot vary the cache key by Accept, so
//      non-WebP clients (Googlebot-Image, Accept: */*, legacy browsers) were
//      forced to DYNAMIC (~660 origin hits/6h).
//   2. Crawlers frequently reorder query parameters (?q=65&url=...&w=640 vs
//      ?url=...&w=640&q=65), fragmenting default cache keys.
//   3. Origin responses carry `Vary: Accept`, which causes unnecessary cache
//      misses across slightly different browser Accept strings even when the
//      negotiated format (webp vs orig) is identical.
//
// This Worker strictly partitions the named Cache API key by negotiated format
// (`_fmt=webp` vs `_fmt=orig`) and canonical sorted `(q, url, w)`, strips Vary
// only on the internal format-partitioned cache entry while keeping `Vary: Accept`
// on the visitor response, and fails completely open on any error.

const ALLOWED_HOSTS = new Set(["shorted.com.au", "www.shorted.com.au"]);
const CACHE_NAME = "shorted-image-cache-v1";
const EDGE_TTL_SECONDS = 604800; // 7 days (matches cache_next_image_optimizer)
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_PARAMS = new Set(["url", "w", "q"]);
const DEEPHOST_IMG_FAILOVER_STATUSES = new Set([500, 502, 503, 504, 521, 522, 523, 524, 530]);
const flaggrImgSnapCache = new Map();

async function resolveImageDeepHostOrigin(env, ctx) {
  const origin = typeof env?.DEEPHOST_WEB_ORIGIN === "string" ? env.DEEPHOST_WEB_ORIGIN.trim().replace(/\/+$/, "") : "";
  if (!origin) return "";
  if (!env?.FLAGGR_API_KEY || !env?.FLAGGR_SERVICE_ID) {
    return String(env?.WEB_DEEPHOST_PRIMARY_ENABLED || "").toLowerCase() === "true" ? origin : "";
  }
  const flagKey = (env.WEB_DEEPHOST_FLAGGR_KEY || "shorted-web-deephost-primary").trim();
  const apiUrl = (env.FLAGGR_API_URL || "https://flaggr.dev").replace(/\/+$/, "");
  const serviceId = env.FLAGGR_SERVICE_ID.trim();
  const environment = (env.FLAGGR_ENVIRONMENT || "production").trim();
  const snapKey = `${apiUrl}|${serviceId}|${environment}`;
  const now = Date.now();
  let entry = flaggrImgSnapCache.get(snapKey);
  if (!entry || (now - entry.fetchedAt) >= 30_000) {
    const popCache = typeof caches !== "undefined" && caches?.default ? caches.default : null;
    const popUrl = `https://flaggr-web-snapshot.internal/sdk/v1/flags?serviceId=${encodeURIComponent(serviceId)}&environment=${encodeURIComponent(environment)}`;
    if (!entry && popCache) {
      try {
        const cached = await popCache.match(popUrl);
        if (cached) {
          const parsed = await cached.json();
          if (parsed?.flags && typeof parsed.fetchedAt === "number") {
            entry = parsed;
            flaggrImgSnapCache.set(snapKey, parsed);
          }
        }
      } catch {}
    }
    if (!entry || (now - entry.fetchedAt) >= 30_000) {
      const refresh = async () => {
        try {
          const r = await fetch(`${apiUrl}/api/sdk/v1/flags?serviceId=${encodeURIComponent(serviceId)}&environment=${encodeURIComponent(environment)}`, {
            headers: { Authorization: `Bearer ${env.FLAGGR_API_KEY.trim()}`, Accept: "application/json" },
            signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(1_000) : undefined,
          });
          if (!r.ok) {
            r.body?.cancel?.().catch(() => {});
            return null;
          }
          const data = await r.json();
          if (!Array.isArray(data?.flags)) return null;
          const byKey = {};
          for (const f of data.flags) if (f?.key) byKey[f.key] = f;
          const fresh = { flags: byKey, fetchedAt: Date.now() };
          flaggrImgSnapCache.set(snapKey, fresh);
          if (popCache) {
            popCache.put(popUrl, new Response(JSON.stringify(fresh), { headers: { "content-type": "application/json", "cache-control": "public, max-age=300" } })).catch(() => {});
          }
          return fresh;
        } catch {
          return null;
        }
      };
      if (entry && (now - entry.fetchedAt) < 300_000 && ctx?.waitUntil) {
        ctx.waitUntil(refresh());
      } else {
        const loaded = await refresh();
        if (loaded) entry = loaded;
      }
    }
  }
  const flag = entry?.flags?.[flagKey];
  if (!flag || flag.enabled === false) return "";
  return flag.defaultValue === true ? origin : "";
}
// External news publisher CDNs render exclusively inside fixed-aspect NewsCard
// slots (~380–512px wide). Next.js <Image fill> emits 7 srcset widths (256..2048)
// which image crawlers scrape exhaustively, causing ~54% of /_next/image traffic
// to miss on unique one-shot widths. Collapsing them to a single crisp 640px/q65
// variant cuts origin transforms ~6-7x while preserving visual fidelity.
const NEWS_PUBLISHER_HOSTS = new Set([
  "kalkinemedia.com",
  "www.kalkinemedia.com",
  "stockhead.com.au",
  "www.stockhead.com.au",
  "fool.com.au",
  "www.fool.com.au",
  "smallcaps.com.au",
  "www.smallcaps.com.au",
]);
const NEWS_CANONICAL_WIDTH = "640";
const NEWS_CANONICAL_QUALITY = "65";
const STRIP_STORED_HEADERS = [
  "age",
  "date",
  "cf-ray",
  "cf-cache-status",
  "x-vercel-id",
  "x-vercel-cache",
  "content-encoding",
  "content-length",
  "transfer-encoding",
  "vary",
  "set-cookie",
  "cdn-cache-control",
  "vercel-cdn-cache-control",
  "cloudflare-cdn-cache-control",
];

export function parseImageRequest(request, url) {
  if (request.method !== "GET" && request.method !== "HEAD") return null;
  if (!ALLOWED_HOSTS.has(url.hostname) || url.pathname !== "/_next/image") return null;

  for (const name of url.searchParams.keys()) {
    if (!ALLOWED_PARAMS.has(name)) return null;
  }

  const rawUrl = url.searchParams.get("url");
  const rawW = url.searchParams.get("w");
  const rawQ = url.searchParams.get("q") ?? "75";
  if (!rawUrl || rawUrl.length > 2048) return null;
  if (!rawW || !/^\d{2,4}$/.test(rawW)) return null;
  if (!/^\d{1,3}$/.test(rawQ)) return null;

  const host = upstreamHost(rawUrl);
  const isNewsPublisher = NEWS_PUBLISHER_HOSTS.has(host);
  const w = isNewsPublisher ? NEWS_CANONICAL_WIDTH : rawW;
  const q = isNewsPublisher ? NEWS_CANONICAL_QUALITY : rawQ;

  const accept = request.headers.get("accept") ?? "";
  const fmt = /\bimage\/webp\b/i.test(accept) ? "webp" : "orig";
  const encodedUrl = encodeURIComponent(rawUrl);

  return {
    fmt,
    w,
    q,
    rawUrl,
    host,
    cacheKeyUrl: `https://shorted.com.au/_next/image?_fmt=${fmt}&q=${q}&url=${encodedUrl}&w=${w}`,
    originUrl: `${url.origin}/_next/image?url=${encodedUrl}&w=${w}&q=${q}`,
  };
}

function upstreamHost(rawUrl) {
  try {
    return new URL(rawUrl).hostname.toLowerCase();
  } catch {
    return "relative";
  }
}

function isCacheableImageResponse(response, fmt) {
  const h = response.headers;
  if (response.status !== 200) return false;
  if (h.has("set-cookie") || h.has("cf-mitigated") || h.has("content-range")) return false;
  const ct = (h.get("content-type") ?? "").toLowerCase();
  if (!ct.startsWith("image/")) return false;
  if (fmt === "orig" && ct.startsWith("image/webp")) {
    // Never store a WebP payload in the non-WebP fallback partition.
    return false;
  }
  const cc = h.get("cache-control") ?? "";
  if (/(?:no-store|private)/i.test(cc)) return false;
  const len = Number(h.get("content-length") ?? 0);
  if (Number.isFinite(len) && len > MAX_IMAGE_BYTES) return false;
  return true;
}

function buildVisitorResponse(source, outcome, fmt, started, isHead) {
  const headers = new Headers(source.headers);
  headers.set("vary", "Accept");
  headers.set("x-shorted-image-cache", outcome);
  const dur = Math.max(0, Date.now() - started);
  headers.set("server-timing", `img;desc="${outcome}", fmt;desc="${fmt}", total;dur=${dur}`);
  return new Response(isHead ? null : source.body, {
    status: source.status,
    statusText: source.statusText,
    headers,
  });
}

export default {
  async fetch(request, env, ctx) {
    const started = Date.now();
    const url = new URL(request.url);
    const parsed = parseImageRequest(request, url);
    if (!parsed) return fetch(request);

    const isHead = request.method === "HEAD";
    const hostLabel = upstreamHost(parsed.rawUrl);
    function record(outcome) {
      try {
        env.IMAGE_CACHE?.writeDataPoint({
          indexes: [hostLabel],
          blobs: [outcome, parsed.fmt, parsed.w],
        });
      } catch {
        // Telemetry failure must never break image delivery.
      }
    }

    let cache;
    const cacheKey = new Request(parsed.cacheKeyUrl);
    try {
      cache = await caches.open(CACHE_NAME);
      const existing = await cache.match(cacheKey);
      if (existing) {
        record("hit");
        return buildVisitorResponse(existing, "HIT", parsed.fmt, started, isHead);
      }
    } catch {
      record("unavailable");
      return fetch(request);
    }

    if (isHead) {
      record("bypass-head");
      return fetch(request);
    }

    // Anonymous canonical origin fetch — never forward visitor cookies or auth.
    // For webp fills we also opt into Cloudflare's regional tiered cache via
    // cf.cacheEverything so cold PoP evictions don't re-hit Vercel. Never set
    // cacheEverything for orig on the unpartitioned originUrl so WebP/JPEG
    // cannot collide in tiered cache.
    const deephostOrigin = await resolveImageDeepHostOrigin(env, ctx);
    const parsedOriginUrl = new URL(parsed.originUrl);
    const fetchUrl = deephostOrigin
      ? `${deephostOrigin}${parsedOriginUrl.pathname}${parsedOriginUrl.search}`
      : parsed.originUrl;
    const canonicalHeaders = {
      accept: parsed.fmt === "webp" ? "image/webp,*/*" : "image/jpeg,image/png,*/*",
      "user-agent": "Shorted-Image-Cache/1.0",
    };
    if (deephostOrigin) {
      canonicalHeaders["x-forwarded-host"] = url.host;
      canonicalHeaders["x-forwarded-proto"] = "https";
    }
    const canonical = new Request(fetchUrl, {
      method: "GET",
      headers: canonicalHeaders,
      redirect: "manual",
    });

    let originResp;
    try {
      const fetchOpts = parsed.fmt === "webp"
        ? {
            cf: {
              cacheEverything: true,
              cacheTtlByStatus: { "200-299": EDGE_TTL_SECONDS },
            },
          }
        : undefined;
      originResp = await fetch(canonical, fetchOpts);
      if (deephostOrigin && DEEPHOST_IMG_FAILOVER_STATUSES.has(originResp.status)) {
        originResp.body?.cancel?.().catch(() => {});
        const vercelCanonical = new Request(parsed.originUrl, {
          method: "GET",
          headers: {
            accept: canonicalHeaders.accept,
            "user-agent": canonicalHeaders["user-agent"],
          },
          redirect: "manual",
        });
        originResp = await fetch(vercelCanonical, fetchOpts);
      }
    } catch {
      if (deephostOrigin) {
        try {
          const vercelCanonical = new Request(parsed.originUrl, {
            method: "GET",
            headers: {
              accept: canonicalHeaders.accept,
              "user-agent": canonicalHeaders["user-agent"],
            },
            redirect: "manual",
          });
          originResp = await fetch(vercelCanonical);
        } catch {
          record("origin-error");
          return fetch(request);
        }
      } else {
        record("origin-error");
        return fetch(request);
      }
    }

    if (!isCacheableImageResponse(originResp, parsed.fmt)) {
      record("uncacheable");
      return buildVisitorResponse(originResp, "BYPASS", parsed.fmt, started, false);
    }

    const storedHeaders = new Headers(originResp.headers);
    for (const name of STRIP_STORED_HEADERS) storedHeaders.delete(name);
    storedHeaders.set("cache-control", `public, max-age=${EDGE_TTL_SECONDS}, immutable`);

    // Tee/buffer safely so cache write never blocks streaming to visitor.
    const body = await originResp.arrayBuffer();
    if (body.byteLength > MAX_IMAGE_BYTES) {
      record("too-large");
      return buildVisitorResponse(new Response(body, { status: originResp.status, headers: originResp.headers }), "BYPASS", parsed.fmt, started, false);
    }

    const stored = new Response(body, { status: 200, headers: storedHeaders });
    ctx.waitUntil(cache.put(cacheKey, stored.clone()).catch(() => record("write-error")));
    record("miss");
    return buildVisitorResponse(stored, "MISS", parsed.fmt, started, false);
  },
};
