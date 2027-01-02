// These ISR pages render the same public data for every visitor. Only their
// client islands read the listed query parameters, from the browser location.
const housing = /^\/housing\/(act|nsw|nt|qld|sa|tas|vic|wa)$/;
const ownershipTraderAsx = /^\/ownership\/traders\/asx\/([a-zA-Z0-9]{1,6})$/;
const ownershipFundDetail = /^\/ownership\/funds\/([^/]+)$/;
// Matches both registry keys ("asx:VAS") and super option keys ("australiansuper/Balanced").
const validFundKey = /^(?:[a-zA-Z0-9_-]{2,32}:[a-zA-Z0-9._-]{1,40}|[a-z0-9-]{2,80}\/[^\u0000-\u001f\u007f]{1,120})$/;
const housingFilters = new Set(["sal", "overlays", "metric", "level", "boundaries"]);
const ownershipFilters = new Set(["sel", "sector"]);
const traderAsxFilters = new Set(["director"]);
const fundDetailFilters = new Set(["tab", "view", "focus", "as", "from", "to", "filter", "sel", "fund"]);

function resolveRoute(pathname) {
  if (housing.test(pathname)) {
    return { marker: "housing-state-v1", filters: housingFilters, ttlCap: 86400, canonicalPath: pathname };
  }
  const traderMatch = ownershipTraderAsx.exec(pathname);
  if (traderMatch) {
    return {
      marker: "ownership-trader-asx-v1",
      filters: traderAsxFilters,
      ttlCap: 21600,
      canonicalPath: "/ownership/traders/asx/" + traderMatch[1].toUpperCase(),
    };
  }
  const fundMatch = ownershipFundDetail.exec(pathname);
  if (fundMatch) {
    try {
      const decoded = decodeURIComponent(fundMatch[1]);
      if (validFundKey.test(decoded)) {
        return {
          marker: "ownership-fund-detail-v1",
          filters: fundDetailFilters,
          ttlCap: 86400,
          canonicalPath: "/ownership/funds/" + encodeURIComponent(decoded),
        };
      }
    } catch {
      return null;
    }
  }
  const staticRoute = staticDocumentRoutes[pathname];
  return staticRoute ? { ...staticRoute, canonicalPath: pathname } : null;
}
const staticDocumentRoutes = {
  "/": { marker: "home-v1", filters: new Set(), ttlCap: 86400 },
  "/housing": {
    marker: "housing-hub-v1",
    filters: new Set(["state", "view", "sal", "overlays", "metric", "level", "boundaries"]),
    ttlCap: 21600,
  },
  "/housing/calculators": { marker: "housing-calculators-v1", filters: new Set(["price", "state"]), ttlCap: 21600 },
  "/ownership": {
    marker: "ownership-hub-v1",
    filters: new Set(["window", "since", "until", "lens", "sector", "from", "to", "sel", "sort"]),
    ttlCap: 21600,
  },
  "/ownership/stocks": {
    marker: "ownership-stocks-v1",
    filters: new Set(["sort", "dir", "industry", "kind", "short", "q", "offset"]),
    ttlCap: 21600,
  },
  "/ownership/connections": { marker: "ownership-connections-v1", filters: ownershipFilters, ttlCap: 21600 },
  "/ownership/notices": {
    marker: "ownership-notices-v1",
    filters: new Set(["window", "stock", "holder", "industry", "since", "until", "type", "q", "kind", "event", "cursor"]),
    ttlCap: 21600,
  },
  "/ownership/changes": {
    marker: "ownership-changes-v1",
    filters: new Set(["tab", "fund", "from", "to", "sel", "window", "since", "until", "event", "kind", "stock", "industry", "holder", "cursor", "type", "q"]),
    ttlCap: 21600,
  },
  "/ownership/funds": {
    marker: "ownership-funds-v1",
    filters: new Set(["type", "view", "manager", "coverage", "funds", "sel"]),
    ttlCap: 21600,
  },
  "/politicians/compare": { marker: "politicians-compare-v1", filters: new Set(["a", "b"]), ttlCap: 21600 },
  "/politicians/gifts": { marker: "politicians-gifts-v1", filters: new Set(["member", "q", "theme"]), ttlCap: 21600 },
  "/calculators": { marker: "calculators-v1", filters: new Set(["tab", "code"]), ttlCap: 21600 },
  "/strategies/short-backtest": { marker: "short-backtest-v1", filters: new Set(["code", "strategy", "period"]), ttlCap: 21600 },
  "/top": { marker: "top-shorts-v1", filters: new Set(["period", "limit"]), ttlCap: 86400 },
};
const maxEdgeTtl = 21600;
// Cap DeepHost standalone x-nextjs-cache: STALE at 55s (below KV's 60s floor)
// so a revalidating ISR page hits local PoP cache without polluting global KV.
const staleEdgeTtlCap = 55;
const publishedVercelCache = new Set(["HIT", "REVALIDATED", "PRERENDER", "MISS"]);
const publicOrSMaxAgeRe = /(?:^|,)\s*(?:public|s-maxage=[1-9]\d*)\b/i;
const deephostFailoverStatuses = new Set([500, 502, 503, 504, 521, 522, 523, 524, 530]);
const deephostBreakerThreshold = 3;
const deephostBreakerCooldownMs = 30_000;

const deephostBreaker = {
  failures: 0,
  openUntil: 0,
};

export function resetPublicDocumentsDeepHostBreaker() {
  deephostBreaker.failures = 0;
  deephostBreaker.openUntil = 0;
}

function recordDeepHostBreakerFailure(now) {
  deephostBreaker.failures += 1;
  if (deephostBreaker.failures >= deephostBreakerThreshold) {
    deephostBreaker.openUntil = now + deephostBreakerCooldownMs;
  }
}

function recordDeepHostBreakerSuccess() {
  deephostBreaker.failures = 0;
  deephostBreaker.openUntil = 0;
}

/** DeepHost's address when it serves this request, or "". shared/deephost-choice.js decides. */
async function isDeepHostPrimaryEnabled(env, request, ctx) {
  const { enabled, origin } = await deepHostChoice(env, request, ctx);
  return enabled ? origin : "";
}

function withOriginHeader(response, label) {
  const headers = new Headers(response.headers);
  headers.set("x-shorted-web-origin", label);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function fetchOriginWithDeepHostFallback(request, env, ctx) {
  const deephostOrigin = await isDeepHostPrimaryEnabled(env, request, ctx);
  if (!deephostOrigin) return withOriginHeader(await fetch(request), "vercel");
  const now = Date.now();
  if (deephostBreaker.openUntil > now) {
    return withOriginHeader(await fetch(request), "vercel-circuit-open");
  }
  const reqUrl = new URL(request.url);
  const targetUrl = `${deephostOrigin}${reqUrl.pathname}${reqUrl.search}`;
  const headers = new Headers(request.headers);
  headers.set("x-forwarded-host", reqUrl.host);
  headers.set("x-forwarded-proto", reqUrl.protocol.replace(":", ""));
  headers.delete("host");
  const isSafe = request.method === "GET" || request.method === "HEAD";
  try {
    const resp = await fetch(targetUrl, {
      method: request.method,
      headers,
      body: isSafe ? undefined : request.body,
      redirect: "manual",
      signal: typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(8_000) : undefined,
    });
    if (isSafe && deephostFailoverStatuses.has(resp.status)) {
      recordDeepHostBreakerFailure(Date.now());
      resp.body?.cancel?.().catch(() => {});
      return withOriginHeader(await fetch(request), "vercel-fallback");
    }
    recordDeepHostBreakerSuccess();
    return withOriginHeader(resp, "deephost");
  } catch {
    recordDeepHostBreakerFailure(Date.now());
    if (isSafe) return withOriginHeader(await fetch(request), "vercel-fallback");
    throw new Error("DeepHost upstream fetch failed");
  }
}
const trackingParams = new Set(["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid"]);
const nextVary = new Set(["accept-encoding", "rsc", "next-router-prefetch", "next-router-state-tree", "next-router-segment-prefetch"]);
// /ownership renders ~2.8 MiB uncompressed HTML (~340 KiB gzipped), so cap at 4 MiB
// (well under Cloudflare KV's 25 MiB limit) instead of dropping /ownership to no-store.
const maxDocumentBytes = 4 * 1024 * 1024;

// Explicit denylist matching stock_document_request in terraform/modules/cloudflare-edge:
// modern browsers and Cloudflare's edge attach standard client-hint, privacy and
// proxy headers (dnt, sec-gpc, sec-ch-ua-full-version-list, cf-ew-via, etc.) that
// do not alter the public HTML representation and previously caused ~77% bypasses.
const deniedHeaders = new Set([
  "proxy-authorization",
  "next-router-state-tree", "next-router-prefetch", "next-router-segment-prefetch", "x-nextjs-data",
  "x-vercel-protection-bypass", "x-prerender-revalidate",
  "range", "if-none-match", "if-modified-since", "if-match", "if-unmodified-since", "if-range",
  "x-forwarded-host", "x-shorted-testing-bypass", "x-shorted-ssr-bypass", "x-shorted-browser-proof",
]);

// Cloudflare evaluates its own bot-management and challenge cookies before
// invoking the Worker. Neither the public fill nor the cache key forwards them.
function onlyEdgeCookies(value) {
  return value.split(";").every(pair => /^(?:__cf_bm|cf_clearance)=[A-Za-z0-9._~+/=-]+$/.test(pair.trim()));
}

function bypassReason(request, url, filters) {
  if (request.method !== "GET" || url.origin !== "https://shorted.com.au") return "method-or-origin";
  const headers = request.headers;
  if (headers.has("authorization") || headers.has("proxy-authorization") || (headers.has("cookie") && !onlyEdgeCookies(headers.get("cookie")))) return "credentials";
  if (headers.has("x-real-ip") && headers.get("x-real-ip") !== headers.get("cf-connecting-ip")) return "forwarding";
  if (headers.has("rsc") || headers.has("next-action") || url.searchParams.has("_rsc")) return "next-navigation";
  const accept = headers.get("accept");
  if (accept) {
    const types = accept.split(",").map(type => type.split(";")[0].trim().toLowerCase());
    if (types.includes("text/x-component") || (!types.includes("text/html") && !types.includes("*/*"))) {
      return "representation";
    }
  }
  if (headers.has("sec-fetch-dest") && headers.get("sec-fetch-dest") !== "document") return "representation";
  if (/(?:^|,)\s*no-store\b/i.test(headers.get("cache-control") ?? "")) return "cache-directive";
  let headerCount = 0;
  for (const name of headers.keys()) {
    headerCount += 1;
    if (headerCount > 40 || deniedHeaders.has(name)) return "other-header";
  }
  for (const [name, value] of url.searchParams.entries()) {
    if (filters.has(name) || trackingParams.has(name)) continue;
    // Crawlers occasionally split unescaped "&" in GICS sector names on /ownership/connections
    // (e.g. "Health Care Equipment & Services" -> " Services="). The server HTML ignores all query params.
    if (filters === ownershipFilters && value === "" && name.startsWith(" ")) continue;
    return "other-query";
  }
  return null;
}

function publishedTTL(response, ttlCap) {
  const h = response.headers;
  const vercelCache = h.get("x-vercel-cache");
  const nextjsCache = h.get("x-nextjs-cache");
  const originCache = vercelCache ?? nextjsCache;
  const isDeepHostStale = !vercelCache && nextjsCache === "STALE";
  if (response.status !== 200 || h.has("set-cookie") || h.has("cf-mitigated") || h.has("content-range") ||
      !/^text\/html(?:;|$)/i.test(h.get("content-type") ?? "") ||
      (!publishedVercelCache.has(originCache) && !isDeepHostStale)) return 0;
  if (!publicOrSMaxAgeRe.test(h.get("cache-control") ?? "")) return 0;
  let freshness = ttlCap;
  for (const name of ["cache-control", "cdn-cache-control", "cloudflare-cdn-cache-control", "vercel-cdn-cache-control"]) {
    const directives = h.get(name) ?? "";
    if (/(?:no-store|private|no-cache)/i.test(directives)) return 0;
    for (const directive of directives.split(",")) {
      const [key, raw] = directive.trim().toLowerCase().split("=");
      if (key !== "s-maxage" && !(name !== "cache-control" && key === "max-age")) continue;
      if (!/^\d+$/.test(raw ?? "")) return 0;
      freshness = Math.min(freshness, Number(raw));
    }
  }
  if ((h.get("vary") ?? "").split(",").some(name => name.trim() && !nextVary.has(name.trim().toLowerCase()))) return 0;
  if (/nonce-/i.test(h.get("content-security-policy") ?? "")) return 0;
  const age = Number(h.get("age") ?? 0);
  if (!Number.isSafeInteger(age) || age < 0) return 0;
  const ttl = Math.max(0, Math.min(maxEdgeTtl, freshness - age));
  return isDeepHostStale ? Math.min(ttl, staleEdgeTtlCap) : ttl;
}

async function publishedBody(response, marker) {
  if (!response.body) return null;
  if (Number(response.headers.get("content-length")) > maxDocumentBytes) {
    await response.body.cancel();
    return null;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > maxDocumentBytes) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  const html = new TextDecoder().decode(body);
  if (!html.includes('data-public-document="' + marker + '"') || !html.includes("</html>") ||
      /data-isr-shell="empty"|__CF\$cv\$?params|\/cdn-cgi\/challenge-platform|\snonce=["']/i.test(html)) return null;
  return body;
}

// KV is shared between locations. Keep an absolute expiry inside the value:
// a location can see an earlier version during KV propagation. Promoting it
// into the local cache must never renew the original ISR freshness window.
async function readSnapshot(kv, key) {
  const value = await kv.get(key, { type: "arrayBuffer", cacheTtl: 60 });
  if (!value) return null;
  const bytes = new Uint8Array(value);
  const separator = bytes.subarray(0, 16384).indexOf(10);
  if (separator < 0 || bytes.length - separator - 1 > maxDocumentBytes) return null;
  const { expires, headers } = JSON.parse(new TextDecoder().decode(bytes.subarray(0, separator)));
  const ttl = Math.floor((expires - Date.now()) / 1000);
  if (!Number.isSafeInteger(ttl) || ttl <= 0 || ttl > maxEdgeTtl) return null;
  const snapshot = new Response(bytes.subarray(separator + 1), { headers });
  snapshot.headers.set("cache-control", "public, max-age=" + ttl);
  return snapshot;
}

async function writeSnapshot(kv, key, headers, body, ttl) {
  // KV's minimum expiration is 60 seconds. A nearly expired page stays local.
  if (ttl < 60) return;
  const expires = Date.now() + ttl * 1000;
  const prefix = JSON.stringify({ expires, headers: [...headers] }) + "\n";
  if (new TextEncoder().encode(prefix).byteLength > 16384) return;
  const value = await new Blob([prefix, body]).arrayBuffer();
  await kv.put(key, value, { expirationTtl: ttl });
}

function view(response, outcome, started) {
  const result = new Response(response.body, response);
  result.headers.set("cache-control", "private, no-store");
  result.headers.set("x-shorted-document-cache", outcome);
  const dur = Math.max(0, Date.now() - started);
  result.headers.set("server-timing", `doc;desc="${outcome}", total;dur=${dur}`);
  return result;
}

// Prevent Cloudflare's zone HTML cache from storing an unpublished or empty
// build-time ISR shell (e.g. x-vercel-cache: PRERENDER with data-isr-shell="empty")
// when public-documents declines publication and falls through to origin.
function noEdgeStore(response) {
  const headers = new Headers(response.headers);
  headers.set("cloudflare-cdn-cache-control", "no-store");
  headers.set("cdn-cache-control", "no-store");
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export default {
  async fetch(request, env, ctx) {
    const started = Date.now();
    const url = new URL(request.url);
    const route = resolveRoute(url.pathname);
    if (!route) return fetchOriginWithDeepHostFallback(request, env, ctx);
    const cachePath = route.canonicalPath;
    function record(outcome, reason) {
      try {
        env.DOCUMENT_CACHE?.writeDataPoint({ indexes: [cachePath], blobs: reason ? [outcome, reason] : [outcome] });
      } catch {
        // A telemetry failure must not fail the navigation.
      }
    }
    const bypass = bypassReason(request, url, route.filters);
    if (bypass) {
      record("bypass", bypass);
      return fetchOriginWithDeepHostFallback(request, env, ctx);
    }
    let cache;
    // A named cache keeps edge-only entries separate from ordinary CDN reads.
    // The zone bypasses HTML. Override that rule only on this named Cache API
    // key, never on the actual origin fetch or the visitor's response.
    const key = new Request(url.origin + cachePath, { cf: { cacheEverything: true } });
    try {
      cache = await caches.open("shorted-public-documents-v1");
      const existing = await cache.match(key);
      if (existing?.status === 204) {
        record("unpublished", "cooldown");
        return noEdgeStore(await fetchOriginWithDeepHostFallback(request, env, ctx));
      }
      if (existing) {
        record("hit");
        return view(existing, "HIT", started);
      }
    } catch {
      record("unavailable");
      return fetchOriginWithDeepHostFallback(request, env, ctx);
    }
    const snapshotKey = "v1" + cachePath;
    if (env.PUBLIC_DOCUMENTS) {
      try {
        const snapshot = await readSnapshot(env.PUBLIC_DOCUMENTS, snapshotKey);
        if (snapshot) {
          ctx.waitUntil(cache.put(key, snapshot.clone()).catch(() => record("write-error")));
          record("kv-hit");
          return view(snapshot, "KV", started);
        }
      } catch {
        record("kv-error");
      }
    }
    // Only a canonical anonymous request may populate this shared cache.
    const canonical = new Request(key.url, {
      headers: { accept: "text/html", "user-agent": "Shorted-Public-Documents/1.0" },
      redirect: "manual",
    });
    let rejection = "headers";
    try {
      const response = await fetchOriginWithDeepHostFallback(canonical, env, ctx);
      const ttl = publishedTTL(response, route.ttlCap);
      if (ttl) {
        rejection = "document";
        const body = await publishedBody(response, route.marker);
        if (body) {
          const headers = new Headers(response.headers);
          for (const name of ["age", "date", "cf-ray", "cf-cache-status", "x-vercel-id", "x-vercel-cache",
            "content-encoding", "content-length", "transfer-encoding", "etag", "cdn-cache-control",
            "vercel-cdn-cache-control", "cloudflare-cdn-cache-control"]) headers.delete(name);
          headers.set("cache-control", "public, max-age=" + ttl);
          const stored = new Response(body, { headers });
          ctx.waitUntil(cache.put(key, stored.clone()).catch(() => record("write-error")));
          if (env.PUBLIC_DOCUMENTS) {
            ctx.waitUntil(writeSnapshot(env.PUBLIC_DOCUMENTS, snapshotKey, headers, body, ttl)
              .catch(() => record("kv-error")));
          }
          record("miss");
          return view(stored, "MISS", started);
        }
      } else {
        await response.body?.cancel();
      }
    } catch {
      rejection = "origin-error";
      // An origin or stream error during the cache fill must not break the page.
    }
    // During outages and while an older ISR deployment is serving, retry the
    // candidate at most once per minute in a warm colo. No origin body is saved.
    ctx.waitUntil(cache.put(key, new Response(null, {
      status: 204, headers: { "cache-control": "public, max-age=60" },
    })).catch(() => record("write-error")));
    record("unpublished", rejection);
    return noEdgeStore(await fetchOriginWithDeepHostFallback(request, env, ctx));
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
