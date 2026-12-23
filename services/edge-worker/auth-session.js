// Anonymous /api/auth/session edge short-circuit.
//
// NextAuth's SessionProvider calls GET /api/auth/session on every anonymous
// page load (~10K/day on shorted.com.au). When the visitor has no NextAuth
// session cookie and no Authorization header, Vercel's handler always answers
// `200 null`. Answering that directly at the Cloudflare edge eliminates ~9.5K
// Fluid Function invocations/day and ~20 MB/day of Fast Origin Transfer while
// keeping signed-in sessions and sign-in/CSRF flows untouched.

const SESSION_COOKIE_RE = /(?:^|;\s*)(?:__(?:Secure|Host)-)?(?:next-auth|authjs)\.session-token(?:\.\d+)?=/i;

export function hasSessionCookie(cookieHeader) {
  if (!cookieHeader) return false;
  return SESSION_COOKIE_RE.test(cookieHeader);
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (
      request.method === "GET" &&
      url.pathname === "/api/auth/session" &&
      !request.headers.has("authorization") &&
      !hasSessionCookie(request.headers.get("cookie"))
    ) {
      return new Response("null", {
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": "private, no-cache, no-store",
          "x-shorted-edge-session": "anon-short-circuit",
        },
      });
    }
    return fetch(request);
  },
};
