// Flaggr-gated Cloudflare Edge Origin Router for shorted.com.au
//
// Evaluates Flaggr flag `shorted-web-deephost-primary` locally (<0.1ms) from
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

export const WEB_DEEPHOST_DEFAULT_FLAG_KEY = "shorted-web-deephost-primary";
export const WEB_DEEPHOST_FLAGGR_DEFAULT_URL = "https://flaggr.dev";
export const WEB_DEEPHOST_FLAGGR_TTL_MS = 10_000;
export const WEB_DEEPHOST_FLAGGR_MAX_STALE_MS = 30_000;
export const WEB_DEEPHOST_FLAGGR_TIMEOUT_MS = 1_000;
export const WEB_DEEPHOST_READ_TIMEOUT_MS = 8_000;
export const WEB_DEEPHOST_MUTATION_TIMEOUT_MS = 20_000;
export const WEB_DEEPHOST_BREAKER_THRESHOLD = 3;
export const WEB_DEEPHOST_BREAKER_COOLDOWN_MS = 30_000;
const EVAL_FLUSH_MS = 30_000;
const EVAL_FLUSH_THRESHOLD = 100;

const SAFE_RETRY_METHODS = new Set(["GET", "HEAD"]);
const INFRA_FAILOVER_STATUSES = new Set([502, 503, 504, 521, 522, 523, 524, 530]);
const SESSION_COOKIE_RE = /(?:^|;\s*)(?:__(?:Secure|Host)-)?(?:next-auth|authjs)\.session-token(?:\.\d+)?=([^;]+)/i;
const CANARY_COOKIE_RE = /(?:^|;\s*)shorted_web_canary=([^;]+)/i;
const FLAGGR_TARGET_COOKIE_RE = /(?:^|;\s*)shorted_flaggr_target=([^;]+)/;
const NEXT_STATIC_PREFIX = "/_next/static/";

function fromBase64Url(str) {
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

export async function verifyFlaggrTargetCookie(cookieHeader, secret, nowSec = Math.floor(Date.now() / 1000)) {
  if (!cookieHeader || !secret || typeof crypto === "undefined" || !crypto.subtle) return null;
  const m = FLAGGR_TARGET_COOKIE_RE.exec(cookieHeader);
  if (!m) return null;
  const parts = m[1].trim().split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      enc.encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const sigBytes = fromBase64Url(parts[2]);
    const ok = await crypto.subtle.verify("HMAC", key, sigBytes, enc.encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;
    const payload = JSON.parse(new TextDecoder().decode(fromBase64Url(parts[1])));
    if (!payload || typeof payload !== "object") return null;
    if (typeof payload.exp !== "number" || payload.exp < nowSec) return null;
    const email = typeof payload.e === "string" ? payload.e.trim().toLowerCase() : "";
    const userId = typeof payload.u === "string" ? payload.u.trim() : "";
    if (!email && !userId) return null;
    return { email, userId };
  } catch {
    return null;
  }
}

const snapshotCache = new Map();
const snapshotRefreshUntil = new Map();
const localEvalCounts = new Map();
let localEvalLastFlush = 0;

const circuitBreaker = {
  failures: 0,
  openUntil: 0,
};

export function resetWebOriginRouterState() {
  snapshotCache.clear();
  snapshotRefreshUntil.clear();
  localEvalCounts.clear();
  localEvalLastFlush = 0;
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

function fnv1a32(input) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

function rolloutBucket(seed) {
  return fnv1a32(seed) % 100;
}

function decodeJwtPayloadUnverified(token) {
  try {
    const parts = String(token || "").split(".");
    if (parts.length !== 3) return null;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const json = atob(padded);
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function extractWebEvalContext(request) {
  const headers = request?.headers;
  const cookie = headers?.get("cookie") || "";
  const canaryHeader = headers?.get("x-shorted-canary-target")?.trim() || "";
  const canaryCookieMatch = CANARY_COOKIE_RE.exec(cookie);
  const canaryTarget = canaryHeader || (canaryCookieMatch ? decodeURIComponent(canaryCookieMatch[1]).trim() : "");

  let userId = "";
  let email = "";
  const auth = headers?.get("authorization") || "";
  if (/^Bearer\s+/i.test(auth)) {
    const claims = decodeJwtPayloadUnverified(auth.replace(/^Bearer\s+/i, "").trim());
    if (claims) {
      if (typeof claims.sub === "string") userId = claims.sub;
      if (typeof claims.user_id === "string" && !userId) userId = claims.user_id;
      if (typeof claims.email === "string") email = claims.email;
    }
  }

  const sessionMatch = SESSION_COOKIE_RE.exec(cookie);
  const sessionHash = sessionMatch ? `sess:${fnv1a32(sessionMatch[1]).toString(16)}` : "";
  const clientIp = headers?.get("cf-connecting-ip")?.trim() || "";
  const ipHash = clientIp ? `ip:${fnv1a32(clientIp).toString(16)}` : "";

  const targetingKey = canaryTarget || userId || email || sessionHash || ipHash || "anonymous";
  const url = request?.url ? new URL(request.url) : null;

  return {
    targetingKey,
    userId,
    email,
    canaryTarget,
    path: url ? url.pathname : "/",
    country: headers?.get("cf-ipcountry")?.trim() || "",
  };
}

function matchTargetingCondition(cond, evalCtx) {
  if (!cond || typeof cond !== "object") return false;
  const attr = String(cond.attribute || "");
  const actual = evalCtx[attr];
  if (actual === undefined || actual === null || actual === "") return false;
  const isEmail = attr === "email";
  const actualStr = isEmail ? String(actual).toLowerCase() : String(actual);
  const normTarget = (v) => (isEmail ? String(v).toLowerCase() : String(v));
  const op = String(cond.operator || "equals").toLowerCase();
  const target = cond.value;

  switch (op) {
    case "equals":
    case "eq":
      return actualStr === normTarget(target);
    case "not_equals":
    case "neq":
      return actualStr !== normTarget(target);
    case "in":
      return Array.isArray(target) && target.map(normTarget).includes(actualStr);
    case "not_in":
      return Array.isArray(target) && !target.map(normTarget).includes(actualStr);
    case "contains":
      return actualStr.includes(normTarget(target));
    case "starts_with":
      return actualStr.startsWith(normTarget(target));
    case "ends_with":
      return actualStr.endsWith(normTarget(target));
    default:
      return false;
  }
}

export function evaluateFlaggrBooleanLocally(flag, evalCtx, fallback = false) {
  if (!flag || typeof flag !== "object") return fallback;
  const defaultVal = typeof flag.defaultValue === "boolean" ? flag.defaultValue : fallback;
  if (flag.enabled === false) return defaultVal;

  const ids = new Set();
  for (const v of [evalCtx.targetingKey, evalCtx.userId, evalCtx.email, evalCtx.canaryTarget]) {
    if (typeof v === "string" && v.length > 0) {
      ids.add(v);
      ids.add(v.toLowerCase());
    }
  }

  if (Array.isArray(flag.overrides) && flag.overrides.length > 0 && ids.size > 0) {
    const sorted = flag.overrides
      .slice()
      .sort((a, b) => (Number(b && b.priority) || 0) - (Number(a && a.priority) || 0));
    for (const ov of sorted) {
      if (!ov || !Array.isArray(ov.identifiers)) continue;
      if (ov.identifiers.some((id) => ids.has(String(id)) || ids.has(String(id).toLowerCase()))) {
        if (typeof ov.value === "boolean") return ov.value;
      }
    }
  }

  if (Array.isArray(flag.targeting)) {
    for (const rule of flag.targeting) {
      if (!rule || typeof rule !== "object") continue;
      const conds = Array.isArray(rule.conditions) ? rule.conditions : [];
      const op = rule.conditionOperator === "or" ? "or" : "and";
      const matched = conds.length === 0
        ? true
        : op === "or"
          ? conds.some((c) => matchTargetingCondition(c, evalCtx))
          : conds.every((c) => matchTargetingCondition(c, evalCtx));
      if (!matched) continue;
      if (typeof rule.rolloutPercentage === "number" && rule.rolloutPercentage < 100) {
        if (rule.rolloutPercentage <= 0) continue;
        const bucket = rolloutBucket(`${flag.key}:${evalCtx.targetingKey || ""}`);
        if (bucket >= rule.rolloutPercentage) continue;
      }
      if (typeof rule.value === "boolean") return rule.value;
    }
  }

  return defaultVal;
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

async function fetchFlaggrSnapshot(env, apiUrl, serviceId, environment, ttlMs, now, ctx) {
  const snapKey = `${apiUrl}|${serviceId}|${environment}`;
  const l1 = snapshotCache.get(snapKey);
  if (l1 && (now - l1.fetchedAt) < ttlMs) return l1;

  const popCache = typeof caches !== "undefined" && caches?.default ? caches.default : null;
  const popCacheUrl = `https://flaggr-web-snapshot.internal/sdk/v1/flags?serviceId=${encodeURIComponent(serviceId)}&environment=${encodeURIComponent(environment)}`;
  let cachedEntry = l1 || null;

  if (!cachedEntry && popCache) {
    try {
      const popResp = await popCache.match(popCacheUrl);
      if (popResp) {
        const parsed = await popResp.json();
        if (parsed && parsed.flags && typeof parsed.fetchedAt === "number") {
          cachedEntry = parsed;
          snapshotCache.set(snapKey, parsed);
          if ((now - parsed.fetchedAt) < ttlMs) return parsed;
        }
      }
    } catch {
      // Cache API unavailable; continue to network fetch.
    }
  }

  const timeoutMs = Number(env.WEB_DEEPHOST_FLAGGR_TIMEOUT_MS) > 0
    ? Number(env.WEB_DEEPHOST_FLAGGR_TIMEOUT_MS)
    : WEB_DEEPHOST_FLAGGR_TIMEOUT_MS;
  const refreshLockMs = Math.max(timeoutMs + 1_000, 5_000);

  const runRefresh = async () => {
    const headers = {
      Authorization: `Bearer ${env.FLAGGR_API_KEY.trim()}`,
      Accept: "application/json",
    };
    if (cachedEntry?.etag) headers["If-None-Match"] = cachedEntry.etag;
    const url = `${apiUrl}/api/sdk/v1/flags?serviceId=${encodeURIComponent(serviceId)}&environment=${encodeURIComponent(environment)}`;
    try {
      const resp = await fetch(url, {
        method: "GET",
        headers,
        signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function"
          ? AbortSignal.timeout(timeoutMs)
          : undefined,
      });
      if (resp.status === 304 && cachedEntry) {
        resp.body?.cancel?.().catch(() => {});
        const refreshed = { ...cachedEntry, fetchedAt: Date.now() };
        snapshotCache.set(snapKey, refreshed);
        return refreshed;
      }
      if (!resp.ok) {
        resp.body?.cancel?.().catch(() => {});
        return null;
      }
      const data = await resp.json();
      if (!data || !Array.isArray(data.flags)) return null;
      const byKey = {};
      for (const f of data.flags) {
        if (f && typeof f.key === "string") byKey[f.key] = f;
      }
      const entry = {
        flags: byKey,
        etag: resp.headers?.get?.("etag") ?? null,
        fetchedAt: Date.now(),
      };
      snapshotCache.set(snapKey, entry);
      if (popCache) {
        try {
          await popCache.put(
            popCacheUrl,
            new Response(JSON.stringify(entry), {
              headers: {
                "Content-Type": "application/json",
                "Cache-Control": `public, max-age=${Math.max(30, Math.round(WEB_DEEPHOST_FLAGGR_MAX_STALE_MS / 1000))}`,
              },
            }),
          );
        } catch {
          // Non-fatal PoP cache write.
        }
      }
      return entry;
    } catch {
      return null;
    } finally {
      snapshotRefreshUntil.delete(snapKey);
    }
  };

  if (cachedEntry && (now - cachedEntry.fetchedAt) < WEB_DEEPHOST_FLAGGR_MAX_STALE_MS && ctx?.waitUntil) {
    const lockUntil = snapshotRefreshUntil.get(snapKey) || 0;
    if (lockUntil <= now) {
      snapshotRefreshUntil.set(snapKey, now + refreshLockMs);
      safeWaitUntil(ctx, () => runRefresh());
    }
    return cachedEntry;
  }

  const loaded = await runRefresh();
  if (loaded) return loaded;
  if (cachedEntry && (Date.now() - cachedEntry.fetchedAt) < WEB_DEEPHOST_FLAGGR_MAX_STALE_MS) {
    return cachedEntry;
  }
  return null;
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

export async function resolveDeepHostPrimaryEnabled(env, request, now = Date.now(), ctx = null) {
  const origin = typeof env?.DEEPHOST_WEB_ORIGIN === "string" ? env.DEEPHOST_WEB_ORIGIN.trim() : "";
  if (!origin) return { enabled: false, flagKey: WEB_DEEPHOST_DEFAULT_FLAG_KEY };

  const flagKey = (env.WEB_DEEPHOST_FLAGGR_KEY || WEB_DEEPHOST_DEFAULT_FLAG_KEY).trim();
  if (!isFlaggrConfigured(env)) {
    return { enabled: String(env.WEB_DEEPHOST_PRIMARY_ENABLED || "").toLowerCase() === "true", flagKey };
  }

  const apiUrl = (env.FLAGGR_API_URL || WEB_DEEPHOST_FLAGGR_DEFAULT_URL).replace(/\/+$/, "");
  const serviceId = env.FLAGGR_SERVICE_ID.trim();
  const environment = (env.FLAGGR_ENVIRONMENT || "production").trim();
  const ttlMs = Number(env.WEB_DEEPHOST_FLAGGR_TTL_MS) > 0
    ? Number(env.WEB_DEEPHOST_FLAGGR_TTL_MS)
    : WEB_DEEPHOST_FLAGGR_TTL_MS;

  const snap = await fetchFlaggrSnapshot(env, apiUrl, serviceId, environment, ttlMs, now, ctx);
  if (!snap || !snap.flags[flagKey]) {
    return { enabled: false, flagKey };
  }

  const evalCtx = extractWebEvalContext(request);
  const verified = await verifyFlaggrTargetCookie(
    request?.headers?.get("cookie") || "",
    env.FLAGGR_API_KEY.trim(),
    Math.floor(now / 1000),
  );
  if (verified) {
    if (verified.email && !evalCtx.email) evalCtx.email = verified.email;
    if (verified.userId && !evalCtx.userId) evalCtx.userId = verified.userId;
    if (!evalCtx.canaryTarget) {
      evalCtx.targetingKey = verified.email || verified.userId || evalCtx.targetingKey;
    }
  }
  const enabled = evaluateFlaggrBooleanLocally(snap.flags[flagKey], evalCtx, false);
  recordLocalEvaluation(env, apiUrl, serviceId, environment, flagKey, enabled, now, ctx);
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
const PUBLISHED_DOC_MARKERS = new Set(["public-stock-isr-v1", "public-isr-v1"]);
const PUBLISHED_CACHE_STATES = new Set(["HIT", "REVALIDATED", "PRERENDER", "MISS"]);
const PUBLIC_OR_SMAXAGE_RE = /(?:^|,)\s*(?:public|s-maxage=[1-9]\d*)\b/i;
const UNCACHEABLE_HTML_BODY_RE = /data-isr-shell="empty"|__CF\$cv\$?params|\/cdn-cgi\/challenge-platform|\snonce=["']/i;
const MAX_EDGE_HTML_BYTES = 2 * 1024 * 1024;

function isCacheableDeepHostHtmlBody(html) {
  return html.includes("</html>") && !UNCACHEABLE_HTML_BODY_RE.test(html);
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

function classifyEdgeCachePolicy(request, url) {
  if (request.method !== "GET") return null;
  const h = request.headers;
  if (h.has("authorization") || h.has("proxy-authorization") || h.has("range")) return null;
  if (/(?:^|,)\s*no-store\b/i.test(h.get("cache-control") ?? "")) return null;

  if (STATIC_IMMUTABLE_PATH_RE.test(url.pathname)) {
    return { kind: "static", ttlSec: 31536000, cacheKeyUrl: `https://shorted-deephost-edge.internal${url.pathname}${url.search}` };
  }
  if (!onlyCloudflareCookies(h.get("cookie") || "")) return null;
  if (h.has("rsc") || h.has("next-action") || url.searchParams.has("_rsc")) return null;

  if (OG_CARD_PATH_RE.test(url.pathname)) {
    return { kind: "og", ttlSec: 86400, cacheKeyUrl: `https://shorted-deephost-edge.internal${url.pathname}${url.search}` };
  }
  if (!url.pathname.startsWith("/api/") && !url.pathname.startsWith("/_next/") && url.search === "") {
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
          return decorateResponse(cached, "deephost-edge-hit", flagKey, true, started, url.origin, deephostOrigin);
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
        const storeHeaders = new Headers(toStore.headers);
        const edgeTtl = cachePolicy.kind === "html"
          ? resolveOriginEdgeTtl(decorated, cachePolicy.ttlSec)
          : cachePolicy.ttlSec;
        storeHeaders.set("cache-control", `public, max-age=${edgeTtl}`);
        storeHeaders.delete("vary");
        if (cachePolicy.kind === "html") {
          safeWaitUntil(
            ctx,
            (async () => {
              const buf = await toStore.arrayBuffer();
              if (buf.byteLength > MAX_EDGE_HTML_BYTES) return;
              const html = new TextDecoder().decode(buf);
              if (!isCacheableDeepHostHtmlBody(html)) return;
              await popCache.put(
                cachePolicy.cacheKeyUrl,
                new Response(buf, { status: toStore.status, headers: storeHeaders }),
              );
            })(),
          );
        } else {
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
