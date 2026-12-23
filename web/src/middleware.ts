import { NextResponse } from "next/server";
import type { NextFetchEvent, NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { STOCK_CODE_PATTERN } from "./app/shorts/[stockCode]/stock-page-shared";
import { getFlaggrSnapshot, readFlaggrConfig } from "./@/lib/flags/flaggr";
import {
  decideUiVariant,
  decisionNeedsIdentity,
  parseUiPreview,
  type UiIdentity,
} from "./@/lib/flags/ui-uplift";
import {
  UI_COOKIE,
  UI_PREVIEW_COOKIE,
  UI_PREVIEW_PARAM,
  UI_UPLIFT,
  isUpliftTwinPath,
  upliftPathFor,
  type UiVariant,
} from "./@/lib/ui-variant";

// ---------------------------------------------------------------------------
// Browser rate limiting no longer lives here.
//
// This middleware used to run an Upstash sliding-window/token-bucket check on
// every request to an API-ish path. That put a Redis round trip in front of
// hot browser traffic, against the same Upstash database that backs the page
// cache — the coupling that exhausted the command quota and simultaneously
// degraded rate limiting and froze the cache.
//
// Per-minute browser limiting is now enforced at the Cloudflare edge, in
// services/edge-worker/worker.js, on the shorted.com.au route — which is the
// only place that sees the REAL client IP (here, behind the CDN, it does not)
// and which rejects a request before it costs a Vercel invocation at all.
// Per-TIER limits and monthly quotas are enforced in-process by the Go API
// (services/pkg/ratelimit); individual route handlers still call
// `rateLimit()` from ~/@/lib/rate-limit for their own per-route ceilings.
//
// What remains here is auth, canonicalisation redirects, the first-party
// identity marker below, and the UI uplift gate (applyUiVariant).
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// First-party identity for rewrite-proxied traffic
//
// THE PROBLEM THIS SOLVES. next.config.mjs rewrites the Connect-RPC paths to
// api.shorted.com.au on purpose, so client-side reads hit the Cloudflare Worker
// cache. That rewrite is performed BY VERCEL, so by the time the request
// reaches the worker its source address is a shared Vercel egress IP — every
// anonymous visitor in a region collapses onto a handful of addresses. An
// anonymous per-IP bucket at the API edge would therefore 429 real users, which
// is exactly why the edge limiter shipped with enforcement disabled.
//
// THE FIX. Next.js rewrites cannot add headers, but middleware can: request
// headers set via `NextResponse.next({ request: { headers } })` are what the
// downstream rewrite sends to its destination. So we stamp the SAME first-party
// marker the SSR fetcher uses (web/src/app/actions/config.ts) — the secret
// header AND the user-agent marker, never one alone — and the worker routes
// those requests into a first-party runaway bucket instead of the anonymous
// per-IP one. The end user is still limited: by their REAL IP, one hop earlier,
// on the shorted.com.au worker route.
//
// COST. This adds a middleware invocation to the RPC paths, which is why the
// handler short-circuits on them before any other work.
// ---------------------------------------------------------------------------

// Mirrors the rewrite rules in web/next.config.mjs. Anything Vercel proxies to
// the shorts API / edge host belongs here.
const REWRITE_PROXIED_PREFIXES = [
  "/register.v1.RegisterService/",
  "/api/stocks/",
  "/api/algolia/",
  "/edge/v1/",
];

// One regex covers every shorts.v1alpha1 domain service, matching the
// regex-constrained rewrite source in next.config.mjs, so a new domain service
// gets the marker without touching this file.
const REWRITE_PROXIED_PATTERN = /^\/shorts\.v1alpha1\.[A-Za-z]+Service\//;

// Kept in sync with web/src/app/actions/config.ts (the SSR fetcher) and with
// terraform/modules/cloudflare-edge (the zone skip rule + worker vars). The
// worker requires BOTH the UA marker and the exact secret — never the UA alone.
const SSR_BYPASS_HEADER = "x-shorted-ssr-bypass";
const SSR_USER_AGENT_MARKER = "shorted-web-ssr";
const SSR_USER_AGENT = "shorted-web-ssr/1.0 (+https://shorted.com.au)";

function isRewriteProxiedPath(pathname: string): boolean {
  return (
    REWRITE_PROXIED_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
    REWRITE_PROXIED_PATTERN.test(pathname)
  );
}

/**
 * Append the first-party marker to a user-agent without clobbering it.
 *
 * The original UA is preserved as a PREFIX so downstream bot detection — and
 * crawler identification at the Cloudflare edge, where a verified Googlebot
 * must never be rate limited — still sees the true client. Idempotent: a UA
 * that already carries the marker is returned unchanged, so a request that
 * passed through the SSR fetcher and then this middleware is not double-tagged.
 */
export function appendSsrUserAgent(userAgent: string | null): string {
  if (!userAgent) return SSR_USER_AGENT;
  return userAgent.includes(SSR_USER_AGENT_MARKER)
    ? userAgent
    : `${userAgent} ${SSR_USER_AGENT}`;
}

/**
 * Stamp the first-party marker onto a rewrite-proxied request.
 *
 * Returns `null` when the secret is not configured — in that case the request
 * passes through unmarked and the edge treats it as anonymous, which is the
 * status quo, not a regression.
 *
 * The user-agent is APPENDED to, not replaced: the original UA is preserved as
 * a prefix so downstream bot detection (and crawler identification at the edge)
 * still sees the true client.
 */
export function withFirstPartyMarker(request: NextRequest): NextResponse | null {
  const secret = process.env.SHORTED_SSR_BYPASS_SECRET?.trim();
  if (!secret) return null;

  const headers = new Headers(request.headers);
  headers.set(SSR_BYPASS_HEADER, secret);

  headers.set("user-agent", appendSsrUserAgent(headers.get("user-agent")));

  return NextResponse.next({ request: { headers } });
}

// Protected page routes that require authentication
// Note: /shorts and /stocks are public for SEO (Googlebot needs to crawl them)
// Each needs its own entry in `config.matcher`: the gate's every-page entry
// skips client navigation, so a route covered only by it would be protected on
// a page load and not on a client navigation (middleware-ui-variant.test.ts).
export const PROTECTED_ROUTES = [
  "/dashboards",
  "/portfolio",
  "/admin",
  "/developer",
  "/chat",
  // The billing link in the failed-payment email. A signed-out click signs in first.
  "/billing",
];

// Protected API/RPC routes should return API-shaped 401 responses, not signin redirects.
const AUTH_REQUIRED_API_PATHS = [
  "/api/stripe/checkout",
  "/api/stripe/portal",
  "/chat.v1.ChatService",
];

function isMalformedStockPagePath(pathname: string): boolean {
  const segment = /^\/shorts\/([^/]+)/.exec(pathname)?.[1];
  if (!segment || segment === "opengraph-image") return false;

  try {
    return !STOCK_CODE_PATTERN.test(decodeURIComponent(segment).toUpperCase());
  } catch {
    return true;
  }
}

export async function middleware(request: NextRequest, event?: NextFetchEvent) {
  const { pathname } = request.nextUrl;

  // Always bypass auth routes completely to avoid interfering with CSRF
  if (pathname.startsWith("/api/auth") || pathname.startsWith("/api/health")) {
    return NextResponse.next();
  }

  // Rewrite-proxied API traffic: stamp the first-party marker and get out.
  // Deliberately the first branch after the auth bypass — these are the hottest
  // paths in the app and none of the work below applies to them.
  if (isRewriteProxiedPath(pathname)) {
    return withFirstPartyMarker(request) ?? NextResponse.next();
  }

  // Reject paths the stock layout cannot serve before the page renderer starts
  // metadata and data requests. Valid-looking codes still reach the normal 404.
  if (isMalformedStockPagePath(pathname)) {
    return new NextResponse(null, {
      status: 404,
      headers: { "X-Robots-Tag": "noindex" },
    });
  }

  // Canonicalize stock-code case: /shorts/lot → 301 → /shorts/LOT.
  // Case variants returning 200 waste crawl budget on duplicate URLs that
  // only the canonical tag disambiguates.
  // Below an insider-trading code nothing is canonicalised: main's matcher
  // reached /insider-trading/<code> alone, and the UI gate's every-page entry
  // must not start redirecting /insider-trading/bhp/x (a 404 today).
  const caseMatch =
    /^\/(shorts|insider-trading)\/([A-Za-z0-9]{1,5})(\/.*)?$/.exec(pathname);
  if (caseMatch && (caseMatch[1] === "shorts" || !caseMatch[3])) {
    const code = caseMatch[2]!;
    const upper = code.toUpperCase();
    if (code !== upper) {
      const url = request.nextUrl.clone();
      url.pathname = `/${caseMatch[1]}/${upper}${caseMatch[3] ?? ""}`;
      return NextResponse.redirect(url, 301);
    }
  }

  // Weekly report slugs: 301 the ISO form ("2026-W29") to the canonical
  // query-matching path ("10-most-shorted-asx-stocks-week-29-2026").
  // Must happen HERE: a redirect thrown from the streamed page body (behind
  // loading.tsx) degrades to a 200 + meta-refresh, not a real 301.
  // Mirrors ~/@/lib/reports/weekly-slug.ts (kept dependency-free on purpose).
  const weeklyIso = /^\/reports\/weekly\/(\d{4})-W(\d{2})$/.exec(pathname);
  if (weeklyIso) {
    const url = request.nextUrl.clone();
    url.pathname = `/reports/weekly/10-most-shorted-asx-stocks-week-${parseInt(
      weeklyIso[2]!,
      10,
    )}-${weeklyIso[1]}`;
    return NextResponse.redirect(url, 301);
  }
  // Zero-padded week variant ("week-05-2026") → canonical unpadded form,
  // so the padded spelling can't serve a duplicate 200.
  const weeklyPadded =
    /^\/reports\/weekly\/(10-most-shorted-asx-stocks-week-)0(\d)(-\d{4})$/.exec(
      pathname,
    );
  if (weeklyPadded) {
    const url = request.nextUrl.clone();
    url.pathname = `/reports/weekly/${weeklyPadded[1]}${weeklyPadded[2]}${weeklyPadded[3]}`;
    return NextResponse.redirect(url, 301);
  }

  // Check if this is a protected route
  const requiresApiAuth = AUTH_REQUIRED_API_PATHS.some(
    (route) => pathname === route || pathname.startsWith(`${route}/`),
  );

  if (requiresApiAuth) {
    try {
      const token = await readSessionToken(request);

      if (!token?.sub) {
        return NextResponse.json(
          { error: "Authentication required" },
          { status: 401 },
        );
      }
    } catch (error) {
      console.error("[Middleware] API auth check error:", error);
      return NextResponse.json(
        { error: "Authentication required" },
        { status: 401 },
      );
    }
  }

  // Each route and the pages below it, except /developer's: main's matcher
  // reached /developer alone, and the UI gate's every-page entry must not start
  // sending /developer/x (a 404 today) to sign-in.
  const isProtectedRoute = PROTECTED_ROUTES.some(
    (route) =>
      pathname === route ||
      (route !== "/developer" && pathname.startsWith(`${route}/`)),
  );

  // Enforce authentication for protected page routes
  if (isProtectedRoute) {
    const callbackPath = request.nextUrl.search
      ? `${pathname}${request.nextUrl.search}`
      : pathname;
    try {
      const token = await readSessionToken(request);

      // If no valid session, redirect to signin
      if (!token?.sub) {
        const url = new URL("/signin", request.url);
        url.searchParams.set("callbackUrl", callbackPath);
        return NextResponse.redirect(url);
      }

      // Admin route protection
      if (pathname.startsWith("/admin") && !token.isAdmin) {
        return NextResponse.redirect(new URL("/", request.url));
      }
    } catch (error) {
      console.error("[Middleware] Auth check error:", error);
      // On error, redirect to signin to be safe
      const url = new URL("/signin", request.url);
      url.searchParams.set("callbackUrl", callbackPath);
      return NextResponse.redirect(url);
    }
  }

  return applyUiVariant(request, event);
}

function readSessionToken(request: NextRequest) {
  return getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
    cookieName:
      process.env.NODE_ENV === "production"
        ? "__Secure-next-auth.session-token"
        : "next-auth.session-token",
  });
}

// ---------------------------------------------------------------------------
// The UI uplift gate (docs/feature/ui-uplift/README.md)
//
// One Flaggr flag (web-ui-uplift) switches the whole uplift per visitor. The
// answer travels in the `shorted-ui` cookie, which the head script copies onto
// <html data-ui="uplift"> before the first paint; pages whose uplift differs in
// structure have a twin under /uplift that this rewrites to.
//
// THE CLOUDFLARE RULE. Cloudflare caches a document only when the request has
// no cookie and the response sets none. So a cookie is written only when the
// request does not already carry the answer: a cookie-free visitor who gets the
// classic site gets a response with no Set-Cookie at all, exactly as before.
// ---------------------------------------------------------------------------

const UI_COOKIE_MAX_AGE_S = 7 * 24 * 60 * 60;
/** Where a direct request for a twin is sent: no route, so the not-found page. */
export const UI_TWIN_NOT_FOUND_PATH = "/_uplift-twin-not-found";
const UI_PREVIEW_MAX_AGE_S = 30 * 24 * 60 * 60;

// Paths the page matcher in `config` leaves out, repeated here so a direct
// call (the tests, or a future matcher change) cannot put a cookie on an API
// response. Keep the two lists together.
const UI_NON_PAGE_PATTERN =
  /^\/(?:api(?:\/|$)|_next\/|_vercel\/|__|\.well-known\/|cdn-cgi\/|edge\/|embed(?:\/|$)|oauth(?:\/|$)|chart(?:\/|$)|mcp(?:\/|$)|shorts\.v1alpha1\.|register\.v1\.|chat\.v1\.)/;
const UI_FILE_PATTERN = /\.[^/]+$/;
const UI_IMAGE_ROUTE_PATTERN = /(?:^|\/)(?:opengraph-image|twitter-image)(?:\/|$)/;

function isUiPagePath(pathname: string): boolean {
  return (
    !UI_NON_PAGE_PATTERN.test(pathname) &&
    !UI_FILE_PATTERN.test(pathname) &&
    !UI_IMAGE_ROUTE_PATTERN.test(pathname)
  );
}

// Headers the App Router sends on payload fetches (client navigation,
// prefetches) and server actions. Next strips the flight headers (rsc,
// next-router-*) and `_rsc` before the middleware sees the request, so these
// are a second line only; the browser's own fetch metadata below is the test.
const UI_PAYLOAD_HEADERS = [
  "rsc",
  "next-router-prefetch",
  "next-router-state-tree",
  "next-action",
  "x-middleware-prefetch",
];

/**
 * A browser loading a page, as opposed to the App Router fetching a payload
 * for client navigation, a prefetch, or a server action. Only a document
 * request evaluates the flag and writes cookies.
 *
 * Browsers say so in Sec-Fetch-Dest (`document` for a page load, `empty` for
 * the router's fetch). Without it (older browsers, crawlers, curl), a request
 * that accepts text/html is a document; the router's fetch accepts any type
 * and a server action asks for `text/x-component`.
 */
function isDocumentRequest(request: NextRequest): boolean {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  if (request.nextUrl.searchParams.has("_rsc")) return false;
  if (UI_PAYLOAD_HEADERS.some((name) => request.headers.get(name))) return false;
  const dest = request.headers.get("sec-fetch-dest");
  if (dest) return dest === "document" || dest === "iframe";
  return (request.headers.get("accept") ?? "").includes("text/html");
}

function sessionCookieName(): string {
  return process.env.NODE_ENV === "production"
    ? "__Secure-next-auth.session-token"
    : "next-auth.session-token";
}

/** A session cookie is present (next-auth splits a large one into `.0`, `.1`). */
function hasSessionCookie(request: NextRequest): boolean {
  const name = sessionCookieName();
  return request.cookies
    .getAll()
    .some((cookie) => cookie.name === name || cookie.name.startsWith(`${name}.`));
}

/** The signed-in visitor's id and email, for flag targeting only. */
async function readUiIdentity(request: NextRequest): Promise<UiIdentity | null> {
  try {
    const token = await readSessionToken(request);
    if (!token) return null;
    const userId =
      typeof token.id === "string" && token.id
        ? token.id
        : typeof token.sub === "string" && token.sub
          ? token.sub
          : undefined;
    const email = typeof token.email === "string" && token.email ? token.email : undefined;
    return userId !== undefined || email !== undefined ? { userId, email } : null;
  } catch {
    return null;
  }
}

function uiCookieBase(request: NextRequest) {
  return {
    path: "/",
    sameSite: "lax" as const,
    secure: request.nextUrl.protocol === "https:",
  };
}

function setUiCookie(response: NextResponse, request: NextRequest): void {
  response.cookies.set(UI_COOKIE, UI_UPLIFT, {
    ...uiCookieBase(request),
    httpOnly: false, // the head script reads it
    maxAge: UI_COOKIE_MAX_AGE_S,
  });
}

function clearCookie(
  response: NextResponse,
  request: NextRequest,
  name: string,
  httpOnly: boolean,
): void {
  // A deletion needs the path it was set with, or it misses on nested pages.
  response.cookies.set(name, "", {
    ...uiCookieBase(request),
    httpOnly,
    maxAge: 0,
    expires: new Date(0),
  });
}

/**
 * ?ui=uplift | ?ui=classic | ?ui=reset: remember (or forget) the choice and
 * send the visitor back to the same address without the parameter.
 */
function uiPreviewRedirect(
  request: NextRequest,
  choice: UiVariant | "reset",
): NextResponse {
  const url = request.nextUrl.clone();
  url.searchParams.delete(UI_PREVIEW_PARAM);
  const response = NextResponse.redirect(url, 307);
  response.headers.set("Cache-Control", "private, no-store");

  if (choice === "reset") {
    clearCookie(response, request, UI_PREVIEW_COOKIE, true);
    clearCookie(response, request, UI_COOKIE, false);
    return response;
  }

  response.cookies.set(UI_PREVIEW_COOKIE, choice, {
    ...uiCookieBase(request),
    httpOnly: true,
    maxAge: UI_PREVIEW_MAX_AGE_S,
  });
  if (choice === "uplift") setUiCookie(response, request);
  else clearCookie(response, request, UI_COOKIE, false);
  return response;
}

/**
 * The last step for every page request: pick the look, keep the cookie in
 * step with it, and serve the uplift twin where a page has one.
 *
 * A document request decides (the kill switch, then ?ui= previews, then the
 * flag). A client-navigation or prefetch request reuses the cookie the
 * document set, so a tab never mixes the two looks and the flag is never
 * evaluated per payload.
 */
async function applyUiVariant(
  request: NextRequest,
  event?: NextFetchEvent,
): Promise<NextResponse> {
  const { pathname } = request.nextUrl;
  if (!isUiPagePath(pathname)) return NextResponse.next();

  // Twins are reachable only through the rewrite below. A direct request gets
  // the site's own not-found page, as it does today (no route serves /uplift
  // on main): rewritten to a path no route can claim (an `_` folder is private
  // in the App Router), so Next renders app/not-found.tsx with a 404 and its
  // robots meta, and no header today's 404 lacks.
  if (isUpliftTwinPath(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = UI_TWIN_NOT_FOUND_PATH;
    url.search = "";
    return NextResponse.rewrite(url, { status: 404 });
  }

  const isDocument = isDocumentRequest(request);
  if (isDocument) {
    const choice = request.nextUrl.searchParams.get(UI_PREVIEW_PARAM);
    if (choice === "uplift" || choice === "classic" || choice === "reset") {
      return uiPreviewRedirect(request, choice);
    }
  }

  const carriesUplift = request.cookies.get(UI_COOKIE)?.value === UI_UPLIFT;
  let variant: UiVariant = carriesUplift ? "uplift" : "classic";

  if (isDocument) {
    const config = readFlaggrConfig();
    const snapshot = config
      ? await getFlaggrSnapshot({
          config,
          waitUntil: event ? (promise) => event.waitUntil(promise) : undefined,
        })
      : null;
    const inputs = {
      configured: config !== null,
      snapshot,
      preview: parseUiPreview(request.cookies.get(UI_PREVIEW_COOKIE)?.value),
    };
    const identity =
      decisionNeedsIdentity(inputs) && hasSessionCookie(request)
        ? await readUiIdentity(request)
        : null;
    const decision = decideUiVariant({ ...inputs, identity });
    // No snapshot in time (a cold isolate while Flaggr is slow or down): keep
    // the look the visitor already has. Deciding classic here would clear an
    // uplift visitor's cookie and flip their look for one page load.
    if (decision.reason !== "unavailable") variant = decision.variant;
  }

  const twin = variant === "uplift" ? upliftPathFor(pathname) : null;
  let response: NextResponse;
  if (twin) {
    const url = request.nextUrl.clone();
    url.pathname = twin;
    response = NextResponse.rewrite(url);
  } else {
    response = NextResponse.next();
  }

  if (isDocument) {
    if (variant === "uplift" && !carriesUplift) {
      setUiCookie(response, request);
    } else if (variant === "classic" && request.cookies.has(UI_COOKIE)) {
      clearCookie(response, request, UI_COOKIE, false);
    }
  }
  return response;
}

// Configure which routes use this middleware
export const config = {
  matcher: [
    /*
     * Rewrite-proxied API traffic — matched ONLY to stamp the first-party
     * marker (see withFirstPartyMarker). These mirror the rewrite sources in
     * next.config.mjs; without the marker the Cloudflare worker sees a shared
     * Vercel egress IP and cannot tell first-party traffic from an anonymous
     * scraper. A trailing single param compiles to an optional .json suffix, so
     * the catch-all form is required on every one of these.
     */
    // Character-for-character the rewrite source in next.config.mjs, so the
    // two can never drift into matching different sets of services.
    "/:service(shorts\\.v1alpha1\\.[A-Za-z]+Service)/:path*",
    "/register.v1.RegisterService/:path*",
    "/api/stocks/:path*",
    "/api/algolia/:path*",
    "/edge/v1/:path*",
    /*
     * API/RPC routes that need an API-shaped 401.
     * NOTE: /api/market-data, /api/search and /api/community were matched here
     * purely for the removed Upstash rate limiter. Their own route handlers
     * still call rateLimit() directly, and per-minute browser limiting now runs
     * at the edge, so keeping a middleware invocation on them bought nothing.
     */
    "/api/stripe/checkout",
    "/api/stripe/portal",
    "/chat.v1.ChatService/:path*",
    /*
     * Protected page routes (require authentication)
     * Note: /shorts, /stocks, and /shorts/[stockCode] are public for SEO
     */
    "/dashboards",
    "/dashboards/:path*",
    "/portfolio",
    "/portfolio/:path*",
    "/admin",
    "/admin/:path*",
    "/developer",
    "/chat",
    "/chat/:path*",
    "/billing/:path*",
    /*
     * Stock pages: case-canonicalization redirect only (public, no auth)
     */
    "/shorts/:code",
    "/shorts/:code/:path*",
    "/insider-trading/:code",
    /*
     * Weekly reports: ISO-slug → canonical-slug 301 only (public, no auth).
     * NOTE: a trailing single param (":slug") compiles to an optional .json
     * suffix and never matches a real segment — the catch-all form is
     * required (same reason the /shorts matcher needs :code/:path*).
     */
    "/reports/weekly/:slug*",
    /*
     * The UI uplift gate (applyUiVariant). The pages with an uplift twin, and
     * the twins themselves, on every request: client navigation to `/` is
     * rewritten like the document. These repeat UPLIFT_EXACT,
     * UPLIFT_MIRRORED_PREFIXES and UPLIFT_PREFIX in src/config/ui-variant.mjs
     * (Next reads the matcher as a literal, so it cannot import them);
     * middleware-ui-variant.test.ts fails when a twin has no entry here.
     */
    "/",
    "/design-system/:path*",
    "/uplift/:path*",
    /*
     * Every other page, on a document request only. The App Router's own
     * requests (a navigation or prefetch payload sends `RSC: 1`, a server
     * action `Next-Action`) skip the middleware, as they did before the gate:
     * on a page without a twin the gate has nothing to do with them. Left out
     * as well: API and RPC paths, Next and Vercel internals, files with an
     * extension, the rewrite-proxied and dot-named service paths (matched
     * above where they need the middleware), the chrome-less surfaces (/embed,
     * /oauth, /chart), /mcp, and image routes. UI_NON_PAGE_PATTERN in this
     * file repeats the list; change both together.
     */
    {
      source:
        "/((?!api(?:/|$)|_next/|_vercel/|__|\\.well-known/|cdn-cgi/|edge/|embed(?:/|$)|oauth(?:/|$)|chart(?:/|$)|mcp(?:/|$)|shorts\\.v1alpha1\\.|register\\.v1\\.|chat\\.v1\\.|.*\\.[^/]+$|(?:.*/)?(?:opengraph-image|twitter-image)(?:/|$)).*)",
      missing: [
        { type: "header", key: "rsc" },
        { type: "header", key: "next-action" },
      ],
    },
  ],
};
