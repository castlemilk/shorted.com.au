// Whether this request is served by DeepHost instead of Vercel: one answer for every Worker in
// front of shorted.com.au, so that a page and its style files cannot be sent to two builds.
//
// This file is not deployed. Terraform uploads each Worker as one file, so
// `node scripts/flags.mjs sync` writes this, and the flag rules it needs, into web-origin-router.js,
// public-documents.js and image-cache.js between two marked lines. Edit it here, then run that.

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
