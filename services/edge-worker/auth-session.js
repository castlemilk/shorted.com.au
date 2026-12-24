// Anonymous /api/auth/session edge short-circuit + HMAC-signed Flaggr edge target cookie.
//
// 1. NextAuth's SessionProvider calls GET /api/auth/session on every anonymous
//    page load (~10K/day on shorted.com.au). When the visitor has no NextAuth
//    session cookie and no Authorization header, Vercel's handler always answers
//    `200 null`. Answering that directly at the Cloudflare edge eliminates ~9.5K
//    Fluid Function invocations/day and ~20 MB/day of Fast Origin Transfer.
// 2. For signed-in visitors, GET /api/auth/session returns `{ user: { id, email } }`.
//    When FLAGGR_API_KEY is bound, we stamp an HttpOnly, Secure, HMAC-SHA256-signed
//    `shorted_flaggr_target` cookie carrying the verified email/userId so edge
//    Workers (web-origin-router, public-documents, image-cache) can evaluate
//    per-user Flaggr targeting rules (e.g. `ben.ebsworth@gmail.com`) without
//    needing NEXTAUTH_SECRET or allowing client spoofing. Signing out clears it.

const SESSION_COOKIE_RE = /(?:^|;\s*)(?:__(?:Secure|Host)-)?(?:next-auth|authjs)\.session-token(?:\.\d+)?=/i;
const FLAGGR_TARGET_COOKIE_NAME = "shorted_flaggr_target";
const FLAGGR_TARGET_COOKIE_RE = /(?:^|;\s*)shorted_flaggr_target=([^;]+)/;
const TARGET_TTL_SECONDS = 86_400; // 24 hours
const CLEAR_TARGET_COOKIE = `${FLAGGR_TARGET_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

export function hasSessionCookie(cookieHeader) {
  if (!cookieHeader) return false;
  return SESSION_COOKIE_RE.test(cookieHeader);
}

function toBase64Url(bytes) {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function signFlaggrTargetCookie(identity, secret, nowSec = Math.floor(Date.now() / 1000)) {
  if (!secret || typeof crypto === "undefined" || !crypto.subtle) return null;
  const email = typeof identity?.email === "string" ? identity.email.trim().toLowerCase() : "";
  const userId = typeof identity?.userId === "string" ? identity.userId.trim() : "";
  if (!email && !userId) return null;

  const payload = JSON.stringify({ e: email, u: userId, exp: nowSec + TARGET_TTL_SECONDS });
  const enc = new TextEncoder();
  const payloadB64 = toBase64Url(enc.encode(payload));
  const data = `v1.${payloadB64}`;
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
  return `${data}.${toBase64Url(sig)}`;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cookieHeader = request.headers.get("cookie") || "";
    if (
      request.method === "GET" &&
      url.pathname === "/api/auth/session" &&
      !request.headers.has("authorization") &&
      !hasSessionCookie(cookieHeader)
    ) {
      const headers = new Headers({
        "content-type": "application/json",
        "cache-control": "private, no-cache, no-store",
        "x-shorted-edge-session": "anon-short-circuit",
      });
      if (FLAGGR_TARGET_COOKIE_RE.test(cookieHeader)) {
        headers.append("set-cookie", CLEAR_TARGET_COOKIE);
      }
      return new Response("null", { status: 200, headers });
    }

    const originResp = await fetch(request);
    const secret = typeof env?.FLAGGR_API_KEY === "string" ? env.FLAGGR_API_KEY.trim() : "";
    if (
      !secret ||
      request.method !== "GET" ||
      url.pathname !== "/api/auth/session" ||
      originResp.status !== 200 ||
      !(originResp.headers.get("content-type") || "").toLowerCase().includes("application/json")
    ) {
      return originResp;
    }

    try {
      const bodyText = await originResp.clone().text();
      const parsed = JSON.parse(bodyText);
      const user = parsed && typeof parsed === "object" ? parsed.user : null;
      const email = typeof user?.email === "string" ? user.email.trim().toLowerCase() : "";
      const userId = typeof user?.id === "string" ? user.id.trim() : "";

      const headers = new Headers(originResp.headers);
      if (email || userId) {
        const signed = await signFlaggrTargetCookie({ email, userId }, secret);
        if (signed) {
          headers.append(
            "set-cookie",
            `${FLAGGR_TARGET_COOKIE_NAME}=${signed}; Path=/; Max-Age=${TARGET_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax`,
          );
        }
      } else if (FLAGGR_TARGET_COOKIE_RE.test(cookieHeader)) {
        headers.append("set-cookie", CLEAR_TARGET_COOKIE);
      }
      return new Response(bodyText, {
        status: originResp.status,
        statusText: originResp.statusText,
        headers,
      });
    } catch {
      return originResp;
    }
  },
};
