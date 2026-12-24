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
const publishedVercelCache = new Set(["HIT", "REVALIDATED", "PRERENDER", "MISS"]);
const publicOrSMaxAgeRe = /(?:^|,)\s*(?:public|s-maxage=[1-9]\d*)\b/i;
const deephostFailoverStatuses = new Set([500, 502, 503, 504, 521, 522, 523, 524, 530]);
const flaggrTargetCookieRe = /(?:^|;\s*)shorted_flaggr_target=([^;]+)/;
const canaryCookieRe = /(?:^|;\s*)shorted_web_canary=([^;]+)/i;
const flaggrSnapCache = new Map();

function decodeB64Url(str) {
  const b64 = str.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

async function verifyTargetCookie(cookieHeader, secret, nowSec) {
  if (!cookieHeader || !secret || typeof crypto === "undefined" || !crypto.subtle) return null;
  const m = flaggrTargetCookieRe.exec(cookieHeader);
  if (!m) return null;
  const parts = m[1].trim().split(".");
  if (parts.length !== 3 || parts[0] !== "v1") return null;
  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    const ok = await crypto.subtle.verify("HMAC", key, decodeB64Url(parts[2]), enc.encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;
    const p = JSON.parse(new TextDecoder().decode(decodeB64Url(parts[1])));
    if (!p || typeof p.exp !== "number" || p.exp < nowSec) return null;
    return {
      email: typeof p.e === "string" ? p.e.trim().toLowerCase() : "",
      userId: typeof p.u === "string" ? p.u.trim() : "",
    };
  } catch {
    return null;
  }
}

function evaluateFlagForRequest(flag, identity) {
  if (!flag || typeof flag !== "object") return false;
  const def = flag.defaultValue === true;
  if (flag.enabled === false) return def;
  const ids = new Set();
  for (const v of [identity.canaryTarget, identity.email, identity.userId]) {
    if (typeof v === "string" && v.length > 0) {
      ids.add(v);
      ids.add(v.toLowerCase());
    }
  }
  if (Array.isArray(flag.overrides) && ids.size > 0) {
    const sorted = flag.overrides.slice().sort((a, b) => (Number(b?.priority) || 0) - (Number(a?.priority) || 0));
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
      if (conds.length > 0) {
        const op = rule.conditionOperator === "or" ? "or" : "and";
        const check = (c) => {
          const val = identity[String(c?.attribute || "")];
          if (!val) return false;
          const actual = c.attribute === "email" ? String(val).toLowerCase() : String(val);
          const target = c.attribute === "email" ? String(c.value ?? "").toLowerCase() : String(c.value ?? "");
          const cop = String(c.operator || "equals").toLowerCase();
          if (cop === "equals" || cop === "eq") return actual === target;
          if (cop === "in" && Array.isArray(c.value)) return c.value.map((x) => (c.attribute === "email" ? String(x).toLowerCase() : String(x))).includes(actual);
          return false;
        };
        const matched = op === "or" ? conds.some(check) : conds.every(check);
        if (!matched) continue;
        if (typeof rule.value === "boolean") return rule.value;
      }
    }
  }
  return def;
}

async function isDeepHostPrimaryEnabled(env, request, ctx) {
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
  let entry = flaggrSnapCache.get(snapKey);
  if (!entry || (now - entry.fetchedAt) >= 10_000) {
    const popCache = typeof caches !== "undefined" && caches?.default ? caches.default : null;
    const popUrl = `https://flaggr-web-snapshot.internal/sdk/v1/flags?serviceId=${encodeURIComponent(serviceId)}&environment=${encodeURIComponent(environment)}`;
    if (!entry && popCache) {
      try {
        const cached = await popCache.match(popUrl);
        if (cached) {
          const parsed = await cached.json();
          if (parsed?.flags && typeof parsed.fetchedAt === "number") {
            entry = parsed;
            flaggrSnapCache.set(snapKey, parsed);
          }
        }
      } catch {}
    }
    if (!entry || (now - entry.fetchedAt) >= 10_000) {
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
          flaggrSnapCache.set(snapKey, fresh);
          if (popCache) {
            popCache.put(popUrl, new Response(JSON.stringify(fresh), { headers: { "content-type": "application/json", "cache-control": "public, max-age=30" } })).catch(() => {});
          }
          return fresh;
        } catch {
          return null;
        }
      };
      if (entry && (now - entry.fetchedAt) < 30_000 && ctx?.waitUntil) {
        ctx.waitUntil(refresh());
      } else {
        const loaded = await refresh();
        if (loaded) entry = loaded;
      }
    }
  }
  const flag = entry?.flags?.[flagKey];
  if (!flag || flag.enabled === false) return "";
  const cookieHeader = request?.headers?.get("cookie") || "";
  const canaryHeader = request?.headers?.get("x-shorted-canary-target")?.trim() || "";
  const canaryMatch = canaryCookieRe.exec(cookieHeader);
  const canaryTarget = canaryHeader || (canaryMatch ? decodeURIComponent(canaryMatch[1]).trim() : "");
  const verified = await verifyTargetCookie(cookieHeader, env.FLAGGR_API_KEY.trim(), Math.floor(now / 1000));
  const identity = {
    canaryTarget,
    email: verified?.email || "",
    userId: verified?.userId || "",
  };
  return evaluateFlagForRequest(flag, identity) ? origin : "";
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
      resp.body?.cancel?.().catch(() => {});
      return withOriginHeader(await fetch(request), "vercel-fallback");
    }
    return withOriginHeader(resp, "deephost");
  } catch {
    if (isSafe) return withOriginHeader(await fetch(request), "vercel-fallback");
    throw new Error("DeepHost upstream fetch failed");
  }
}
const trackingParams = new Set(["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "fbclid", "gclid"]);
const nextVary = new Set(["accept-encoding", "rsc", "next-router-prefetch", "next-router-state-tree", "next-router-segment-prefetch"]);
const maxDocumentBytes = 2 * 1024 * 1024;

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
  const originCache = h.get("x-vercel-cache") ?? h.get("x-nextjs-cache");
  if (response.status !== 200 || h.has("set-cookie") || h.has("cf-mitigated") || h.has("content-range") ||
      !/^text\/html(?:;|$)/i.test(h.get("content-type") ?? "") || !publishedVercelCache.has(originCache)) return 0;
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
  return Number.isSafeInteger(age) && age >= 0 ? Math.max(0, Math.min(maxEdgeTtl, freshness - age)) : 0;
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
