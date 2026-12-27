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

/**
 * DeepHost's address when it draws the pictures, or "". Every visitor shares a stored picture,
 * so nobody in particular is asked about. shared/deephost-choice.js decides.
 */
async function resolveImageDeepHostOrigin(env, ctx) {
  const { enabled, origin } = await deepHostChoice(env, null, ctx);
  return enabled ? origin : "";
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
 * who happened to ask first. `service` is set when Flaggr's answer decided, and also when Flaggr
 * was asked and gave none: `failed` is then true, and `enabled` is only the safe side. A flag
 * that Flaggr does not have is an answer, so it is neither.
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
  const flags = await deepHostFlags(env, service, now, ctx);
  if (!flags) return { origin, flagKey, enabled: false, service, failed: true };
  const flag = flags[flagKey];
  if (!flag) return { origin, flagKey, enabled: false };
  let visitor = {};
  if (request) {
    const cookie = request.headers.get("cookie");
    visitor = extractWebEvalContext(request, await verifyFlaggrTargetCookie(cookie, service.apiKey, Math.floor(now / 1000)));
  }
  return { origin, flagKey, enabled: evaluateFlag(flag, visitor).value, service };
}
// <<< shared flag code
