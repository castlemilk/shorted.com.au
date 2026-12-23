/**
 * The UI uplift gate in the middleware (docs/feature/ui-uplift/README.md).
 *
 * The rule these tests exist for: Cloudflare caches a document only when the
 * request carries no cookie and the response sets none, so a cookie-free
 * visitor who gets today's site must get a response with no Set-Cookie at all.
 */
import "./helpers/header-keeping-request";

import { NextRequest } from "next/server";
import type { NextFetchEvent } from "next/server";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { getToken } from "next-auth/jwt";

import { readdirSync } from "fs";
import { join } from "path";

import { resetFlaggrSnapshotCache } from "~/@/lib/flags/flaggr";
import { UPLIFT_EXACT, UPLIFT_MIRRORED_PREFIXES, UPLIFT_PREFIX, upliftPathFor } from "~/@/lib/ui-variant";
import { PROTECTED_ROUTES, config, middleware } from "../middleware";

jest.mock("next-auth/jwt", () => ({ getToken: jest.fn() }));

// Next's own matcher compiler (not in its public types), so the test sees the
// regular expressions Next builds from `config.matcher`.
const { getMiddlewareMatchers } = jest.requireActual("next/dist/build/analysis/get-page-static-info") as {
  getMiddlewareMatchers: (matcher: unknown, nextConfig: Record<string, unknown>) => Array<{ regexp: string }>;
};

const mockGetToken = getToken as jest.MockedFunction<typeof getToken>;
const ORIGIN = "https://shorted.com.au";
const FLAG_KEY = "web-ui-uplift";
const ENV_KEYS = ["FLAGGR_API_KEY", "FLAGGR_SERVICE_ID", "FLAGGR_ENVIRONMENT", "FLAGGR_API_URL"] as const;
const savedEnv: Record<string, string | undefined> = {};
const realFetch = global.fetch;

// A browser's page load. Payload requests below override these.
const DOCUMENT_HEADERS = { accept: "text/html,application/xhtml+xml", "sec-fetch-dest": "document" };

function request(path: string, headers: Record<string, string> = {}, origin = ORIGIN, method = "GET") {
  return new NextRequest(`${origin}${path}`, { method, headers: { ...DOCUMENT_HEADERS, ...headers } });
}

function setCookies(response: Response): string[] {
  return (response.headers as unknown as { getSetCookie(): string[] }).getSetCookie();
}

function cookieNamed(response: Response, name: string): string | undefined {
  return setCookies(response).find((c) => c.startsWith(`${name}=`));
}

function configureFlaggr(flags: unknown[] | null) {
  process.env.FLAGGR_API_KEY = "fgr_test_key";
  process.env.FLAGGR_SERVICE_ID = "svc-shorted-web";
  process.env.FLAGGR_API_URL = "https://flaggr.test";
  const fetchMock = jest.fn(async () =>
    flags === null
      ? new Response("down", { status: 503 })
      : new Response(JSON.stringify({ flags }), { status: 200 }),
  );
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

function upliftFlag(overrides: Record<string, unknown> = {}) {
  return { key: FLAG_KEY, type: "boolean", enabled: true, defaultValue: false, targeting: [], overrides: [], ...overrides };
}

function makeEvent() {
  const waitUntil = jest.fn();
  return { event: { waitUntil } as unknown as NextFetchEvent, waitUntil };
}

beforeEach(() => {
  jest.clearAllMocks();
  resetFlaggrSnapshotCache();
  for (const key of ENV_KEYS) {
    savedEnv[key] = process.env[key];
    delete process.env[key];
  }
  (process.env as Record<string, string>).NODE_ENV = "production";
  process.env.NEXTAUTH_SECRET = "test-secret";
  global.fetch = jest.fn(async () => {
    throw new Error("no network in this test");
  }) as unknown as typeof fetch;
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  global.fetch = realFetch;
});

describe("cookie-free classic visitors stay cacheable", () => {
  it.each(["/", "/about", "/shorts/BHP", "/design-system"])(
    "%s without a cookie and without Flaggr gets next() and no Set-Cookie",
    async (path) => {
      const response = await middleware(request(path, { accept: "text/html" }));
      expect(response.headers.get("x-middleware-next")).toBe("1");
      expect(response.headers.get("x-middleware-rewrite")).toBeNull();
      expect(setCookies(response)).toEqual([]);
      expect(response.headers.get("set-cookie")).toBeNull();
      expect(global.fetch).not.toHaveBeenCalled();
    },
  );

  it("a configured flag that answers false sets no cookie either", async () => {
    const fetchMock = configureFlaggr([upliftFlag()]);
    const response = await middleware(request("/", { accept: "text/html" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
    expect(setCookies(response)).toEqual([]);
  });

  it("a Flaggr outage serves classic with no cookie", async () => {
    configureFlaggr(null);
    const response = await middleware(request("/", { accept: "text/html" }));
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(setCookies(response)).toEqual([]);
  });

  it("a Flaggr outage keeps an uplift visitor in the uplift (no flip, no cookie write)", async () => {
    configureFlaggr(null);
    const response = await middleware(request("/", { cookie: "shorted-ui=uplift" }));
    expect(new URL(response.headers.get("x-middleware-rewrite")!).pathname).toBe("/uplift/home");
    expect(setCookies(response)).toEqual([]);
  });
});

describe("?ui= previews", () => {
  it("?ui=uplift answers 307 to the same address without the parameter and sets both cookies", async () => {
    const response = await middleware(request("/shorts/BHP?period=3m&ui=uplift&x=1"));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/shorts/BHP?period=3m&x=1`);
    expect(response.headers.get("cache-control")).toBe("private, no-store");

    const preview = cookieNamed(response, "shorted-ui-preview");
    expect(preview).toMatch(/^shorted-ui-preview=uplift;/);
    expect(preview).toMatch(/Path=\//);
    expect(preview).toMatch(/Max-Age=2592000/);
    expect(preview).toMatch(/HttpOnly/);
    expect(preview).toMatch(/SameSite=lax/i);
    expect(preview).toMatch(/Secure/);

    const ui = cookieNamed(response, "shorted-ui");
    expect(ui).toMatch(/^shorted-ui=uplift;/);
    expect(ui).toMatch(/Path=\//);
    expect(ui).toMatch(/Max-Age=604800/);
    expect(ui).not.toMatch(/HttpOnly/);
    expect(ui).toMatch(/SameSite=lax/i);
  });

  it("?ui=classic remembers the choice and clears the uplift cookie", async () => {
    const response = await middleware(request("/?ui=classic", { cookie: "shorted-ui=uplift" }));
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/`);
    expect(cookieNamed(response, "shorted-ui-preview")).toMatch(/^shorted-ui-preview=classic;/);
    expect(cookieNamed(response, "shorted-ui")).toMatch(/^shorted-ui=;.*Max-Age=0/);
  });

  it("?ui=reset clears both cookies at path /", async () => {
    const response = await middleware(
      request("/about?ui=reset", { cookie: "shorted-ui=uplift; shorted-ui-preview=uplift" }),
    );
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`${ORIGIN}/about`);
    for (const name of ["shorted-ui", "shorted-ui-preview"]) {
      const cookie = cookieNamed(response, name);
      expect(cookie).toMatch(new RegExp(`^${name}=;`));
      expect(cookie).toMatch(/Max-Age=0/);
      expect(cookie).toMatch(/Path=\//);
    }
  });

  it("does not mark cookies Secure on plain http (local dev)", async () => {
    const response = await middleware(request("/?ui=uplift", {}, "http://localhost:3020"));
    expect(response.headers.get("location")).toBe("http://localhost:3020/");
    for (const cookie of setCookies(response)) expect(cookie).not.toMatch(/Secure/);
  });

  it("ignores any other value", async () => {
    const response = await middleware(request("/?ui=bogus"));
    expect(response.status).not.toBe(307);
    expect(setCookies(response)).toEqual([]);
  });
});

describe("serving the uplift", () => {
  it("rewrites / to its twin and sets the cookie the request lacks", async () => {
    const response = await middleware(request("/", { cookie: "shorted-ui-preview=uplift" }));
    expect(new URL(response.headers.get("x-middleware-rewrite")!).pathname).toBe("/uplift/home");
    expect(cookieNamed(response, "shorted-ui")).toMatch(/^shorted-ui=uplift;/);
  });

  it("writes nothing when the request already carries the answer", async () => {
    const response = await middleware(
      request("/", { cookie: "shorted-ui-preview=uplift; shorted-ui=uplift" }),
    );
    expect(new URL(response.headers.get("x-middleware-rewrite")!).pathname).toBe("/uplift/home");
    expect(setCookies(response)).toEqual([]);
  });

  it("mirrors /design-system pages under /uplift and keeps the query", async () => {
    const response = await middleware(
      request("/design-system/controls?tab=a", { cookie: "shorted-ui-preview=uplift; shorted-ui=uplift" }),
    );
    const rewrite = new URL(response.headers.get("x-middleware-rewrite")!);
    expect(rewrite.pathname).toBe("/uplift/design-system/controls");
    expect(rewrite.search).toBe("?tab=a");
  });

  it("serves shared pages as they are (the look switches with CSS)", async () => {
    const response = await middleware(request("/about", { cookie: "shorted-ui-preview=uplift" }));
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
    expect(cookieNamed(response, "shorted-ui")).toMatch(/^shorted-ui=uplift;/);
  });

  it.each(["/uplift", "/uplift/home", "/uplift/design-system/controls"])(
    "answers 404 to a direct request for the twin %s",
    async (path) => {
      const response = await middleware(request(path, { cookie: "shorted-ui=uplift" }));
      expect(response.status).toBe(404);
      expect(response.headers.get("X-Robots-Tag")).toBeNull();
      expect(new URL(response.headers.get("x-middleware-rewrite")!).pathname).toBe("/_uplift-twin-not-found");
    },
  );

  it("deletes the cookie when a request that carries it is decided classic", async () => {
    const response = await middleware(request("/", { cookie: "shorted-ui=uplift" }));
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
    const ui = cookieNamed(response, "shorted-ui");
    expect(ui).toMatch(/^shorted-ui=;/);
    expect(ui).toMatch(/Max-Age=0/);
    expect(ui).toMatch(/Path=\//);
  });
});

describe("the flag", () => {
  it("the kill switch beats a preview", async () => {
    configureFlaggr([upliftFlag({ enabled: false, defaultValue: true })]);
    const response = await middleware(
      request("/", { cookie: "shorted-ui-preview=uplift; shorted-ui=uplift" }),
    );
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
    expect(cookieNamed(response, "shorted-ui")).toMatch(/^shorted-ui=;.*Max-Age=0/);
  });

  it("targets a signed-in user by id and reads the session only when a session cookie is present", async () => {
    configureFlaggr([
      upliftFlag({ overrides: [{ name: "Ben", identifiers: ["user-123"], value: true, priority: 10 }] }),
    ]);
    mockGetToken.mockResolvedValue({ sub: "user-123", id: "user-123", email: "Someone@Example.com" } as never);

    const signedIn = await middleware(
      request("/", { cookie: "__Secure-next-auth.session-token=abc" }),
    );
    expect(mockGetToken).toHaveBeenCalledTimes(1);
    expect(new URL(signedIn.headers.get("x-middleware-rewrite")!).pathname).toBe("/uplift/home");
    expect(cookieNamed(signedIn, "shorted-ui")).toMatch(/^shorted-ui=uplift;/);

    mockGetToken.mockClear();
    const anonymous = await middleware(request("/"));
    expect(mockGetToken).not.toHaveBeenCalled();
    expect(anonymous.headers.get("x-middleware-rewrite")).toBeNull();
    expect(setCookies(anonymous)).toEqual([]);
  });

  it("targets by email and finds a chunked session cookie", async () => {
    configureFlaggr([
      upliftFlag({ overrides: [{ identifiers: ["someone@example.com"], value: true }] }),
    ]);
    mockGetToken.mockResolvedValue({ email: "Someone@Example.com" } as never);
    const response = await middleware(
      request("/about", { cookie: "__Secure-next-auth.session-token.0=abc; __Secure-next-auth.session-token.1=def" }),
    );
    expect(mockGetToken).toHaveBeenCalledTimes(1);
    expect(cookieNamed(response, "shorted-ui")).toMatch(/^shorted-ui=uplift;/);
  });

  it("does not decode the session when a preview already decides", async () => {
    configureFlaggr([upliftFlag()]);
    await middleware(
      request("/", { cookie: "shorted-ui-preview=classic; __Secure-next-auth.session-token=abc" }),
    );
    expect(mockGetToken).not.toHaveBeenCalled();
  });

  it("a session that fails to decode is treated as anonymous", async () => {
    configureFlaggr([upliftFlag({ overrides: [{ identifiers: ["user-123"], value: true }] })]);
    mockGetToken.mockRejectedValue(new Error("bad token"));
    const response = await middleware(request("/", { cookie: "__Secure-next-auth.session-token=abc" }));
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
    expect(setCookies(response)).toEqual([]);
  });

  it("a flag on for everyone puts an anonymous visitor in the uplift", async () => {
    configureFlaggr([upliftFlag({ defaultValue: true })]);
    const response = await middleware(request("/"));
    expect(new URL(response.headers.get("x-middleware-rewrite")!).pathname).toBe("/uplift/home");
    expect(cookieNamed(response, "shorted-ui")).toMatch(/^shorted-ui=uplift;/);
  });

  it("refreshes a stale snapshot in the background through the event's waitUntil", async () => {
    const fetchMock = configureFlaggr([upliftFlag()]);
    await middleware(request("/"));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const later = Date.now() + 31_000;
    const spy = jest.spyOn(Date, "now").mockReturnValue(later);
    try {
      const { event, waitUntil } = makeEvent();
      const response = await middleware(request("/"), event);
      expect(response.headers.get("x-middleware-next")).toBe("1");
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(waitUntil).toHaveBeenCalledTimes(1);
      await waitUntil.mock.calls[0][0];
    } finally {
      spy.mockRestore();
    }
  });
});

describe("client navigation reuses the document's answer", () => {
  // What reaches the middleware: Next strips rsc and next-router-* first, so
  // the browser's fetch metadata is what tells a payload from a page.
  const ROUTER_FETCH = { accept: "*/*", "sec-fetch-dest": "empty" };
  const RSC_HEADERS: Array<Record<string, string>> = [
    ROUTER_FETCH,
    { ...ROUTER_FETCH, "sec-fetch-mode": "cors" },
    { accept: "*/*", "sec-fetch-dest": "" },
    { rsc: "1" },
    { ...ROUTER_FETCH, rsc: "1", "next-router-prefetch": "1" },
    { "next-router-state-tree": "%5B%22%22%5D" },
  ];

  it.each(RSC_HEADERS)("rewrites / for a tab that carries the cookie, without evaluating (%o)", async (headers) => {
    const fetchMock = configureFlaggr([upliftFlag({ enabled: false })]);
    const response = await middleware(request("/", { ...headers, cookie: "shorted-ui=uplift" }));
    expect(new URL(response.headers.get("x-middleware-rewrite")!).pathname).toBe("/uplift/home");
    expect(setCookies(response)).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("serves classic to a tab without the cookie, without evaluating", async () => {
    const fetchMock = configureFlaggr([upliftFlag({ defaultValue: true })]);
    const response = await middleware(request("/", ROUTER_FETCH));
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
    expect(setCookies(response)).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("treats a request that neither names a document nor accepts HTML as a payload", async () => {
    const fetchMock = configureFlaggr([upliftFlag({ defaultValue: true })]);
    const response = await middleware(request("/", { accept: "*/*", "sec-fetch-dest": "" }));
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
    expect(setCookies(response)).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("evaluates for a crawler or curl that accepts HTML without fetch metadata", async () => {
    const fetchMock = configureFlaggr([upliftFlag({ defaultValue: true })]);
    const response = await middleware(request("/", { accept: "text/html", "sec-fetch-dest": "" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(new URL(response.headers.get("x-middleware-rewrite")!).pathname).toBe("/uplift/home");
  });

  it("does not redirect a ?ui= payload request", async () => {
    const response = await middleware(request("/?ui=uplift", ROUTER_FETCH));
    expect(response.status).not.toBe(307);
    expect(setCookies(response)).toEqual([]);
  });

  it("routes a server action on / to the page that rendered it", async () => {
    const response = await middleware(
      request(
        "/",
        { accept: "text/x-component", "sec-fetch-dest": "empty", "next-action": "abc", cookie: "shorted-ui=uplift" },
        ORIGIN,
        "POST",
      ),
    );
    expect(new URL(response.headers.get("x-middleware-rewrite")!).pathname).toBe("/uplift/home");
    expect(setCookies(response)).toEqual([]);
  });
});

describe("paths outside the gate", () => {
  it.each([
    "/api/stripe/checkout",
    "/chat.v1.ChatService/SendMessage",
    "/embed/discord",
    "/oauth/authorize",
    "/chart/BHP",
    "/shorts/BHP/opengraph-image",
  ])("%s never gets a ui cookie or a rewrite", async (path) => {
    mockGetToken.mockResolvedValue({ sub: "user" } as never);
    const response = await middleware(
      request(`${path}?ui=uplift`, { cookie: "shorted-ui-preview=uplift; __Secure-next-auth.session-token=x" }),
    );
    expect(response.status).not.toBe(307);
    expect(response.headers.get("x-middleware-rewrite")).toBeNull();
    expect(setCookies(response).filter((c) => c.startsWith("shorted-ui"))).toEqual([]);
  });
});

describe("the matcher", () => {
  const matchers = getMiddlewareMatchers(config.matcher, {}).map((m) => new RegExp(m.regexp));
  const matches = (path: string) => matchers.some((re) => re.test(path));

  it.each([
    "/",
    "/about",
    "/shorts/BHP",
    "/shorts/BHP/financials",
    "/design-system",
    "/design-system/controls",
    "/uplift/home",
    "/ownership/connections",
    "/reports/weekly/10-most-shorted-asx-stocks-week-29-2026",
  ])("runs on the page %s", (path) => {
    expect(matches(path)).toBe(true);
  });

  it.each([
    "/api/health",
    "/api/revalidate",
    "/_next/static/chunks/main.js",
    "/_next/image",
    "/_vercel/insights/view",
    "/__/auth/handler",
    "/.well-known/api-catalog",
    "/embed/discord",
    "/embed",
    "/oauth/authorize",
    "/chart/BHP",
    "/chart/BHP/image",
    "/mcp",
    "/robots.txt",
    "/sitemap.xml",
    "/feed.xml",
    "/favicon.ico",
    "/opengraph-image",
    // (/shorts/BHP/opengraph-image is still matched, by the older stock-page
    // entry; the gate skips it by path in UI_IMAGE_ROUTE_PATTERN.)
    "/blog/some-post/opengraph-image",
    "/twitter-image",
    "/monitoring.js",
  ])("does not run on %s", (path) => {
    expect(matches(path)).toBe(false);
  });

  // With headers, as Next decides it: `has` / `missing` are evaluated too.
  const matchesRequest = (path: string, headers: Record<string, string> = {}) =>
    unstable_doesMiddlewareMatch({ config, url: path, headers });

  it.each([
    ["a navigation payload", { rsc: "1" }],
    ["a prefetch", { rsc: "1", "next-router-prefetch": "1" }],
    ["a server action", { "next-action": "7f00aa" }],
  ])("skips %s on a page with no twin", (_kind, headers) => {
    for (const path of ["/learn", "/about", "/ownership/connections"]) {
      expect(matchesRequest(path)).toBe(true);
      expect(matchesRequest(path, headers)).toBe(false);
    }
  });

  // The every-page entry skips payload requests, so each path the middleware
  // must see on a client navigation needs an entry of its own. Read from the
  // twin list, the twin routes and the protected routes, so a new one cannot
  // be added without its entry.
  const onEveryRequest = (path: string) => [
    path,
    matchesRequest(path, { rsc: "1" }),
    matchesRequest(path, { "next-action": "7f00aa" }),
  ];

  it.each([
    ...Object.keys(UPLIFT_EXACT),
    ...UPLIFT_MIRRORED_PREFIXES.flatMap((prefix) => [prefix, `${prefix}/x`]),
    UPLIFT_PREFIX,
    `${UPLIFT_PREFIX}/x`,
  ])("runs on every request for %s, which the gate rewrites or refuses", (path) => {
    expect(onEveryRequest(path)).toEqual([path, true, true]);
  });

  // Each page under app/uplift, with the public path it serves.
  function twinRoutes(dir = join(__dirname, "..", "app", "uplift"), route = UPLIFT_PREFIX): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      if (!entry.isDirectory()) return /^page\.(tsx?|jsx?|mdx)$/.test(entry.name) ? [route] : [];
      if (entry.name.startsWith("_")) return [];
      const segment = /^\(.*\)$/.test(entry.name) ? "" : /^\[.*\]$/.test(entry.name) ? "/x" : `/${entry.name}`;
      return twinRoutes(join(dir, entry.name), route + segment);
    });
  }
  const publicPathOf = (twin: string) =>
    Object.entries(UPLIFT_EXACT).find(([, to]) => to === twin)?.[0] ?? twin.slice(UPLIFT_PREFIX.length);

  it("finds the twin routes", () => {
    expect(twinRoutes()).toEqual(expect.arrayContaining(["/uplift/home", "/uplift/design-system"]));
  });

  it.each(twinRoutes())("serves the twin %s for its page on every request", (twin) => {
    const page = publicPathOf(twin);
    expect([page, upliftPathFor(page)]).toEqual([page, twin]);
    expect(onEveryRequest(page)).toEqual([page, true, true]);
  });

  it("runs on every request for each page it sends a signed-out visitor to sign in from", async () => {
    mockGetToken.mockResolvedValue(null);
    const guarded: string[] = [];
    for (const path of PROTECTED_ROUTES.flatMap((route) => [route, `${route}/x`])) {
      const response = await middleware(request(path));
      if (response.headers.get("location")?.startsWith(`${ORIGIN}/signin?`)) guarded.push(path);
    }
    expect(guarded).toEqual(expect.arrayContaining([...PROTECTED_ROUTES]));
    for (const path of guarded) {
      expect(onEveryRequest(path)).toEqual([path, true, true]);
    }
  });

  it("still runs on every request for the stock pages matched before the gate", () => {
    for (const path of ["/shorts/BHP", "/shorts/bhp/financials", "/insider-trading/bhp"]) {
      expect(onEveryRequest(path)).toEqual([path, true, true]);
    }
  });

  it("still covers every path matched before the gate", () => {
    for (const path of [
      "/shorts.v1alpha1.MarketService/GetTopShorts",
      "/register.v1.RegisterService/ListPoliticians",
      "/api/stocks/BHP",
      "/api/algolia/search",
      "/edge/v1/top-shorts",
      "/api/stripe/checkout",
      "/chat.v1.ChatService/SendMessage",
    ]) {
      expect(matches(path)).toBe(true);
    }
  });
});

// The gate added entries to the matcher, so the middleware now runs on pages it
// never saw. Its older branches (stock-code case, weekly slugs, sign-in for
// protected pages) must still act only where the older entries reached.
describe("pages only the gate's entries reach", () => {
  const GATE_ENTRIES = new Set<unknown>(["/", "/design-system/:path*", "/uplift/:path*"]);
  const before = config.matcher.filter((entry) => typeof entry === "string" && !GATE_ENTRIES.has(entry));
  const reachedBefore = (path: string) => unstable_doesMiddlewareMatch({ config: { matcher: before }, url: path });

  it.each([
    "/developer/keys",
    "/developer/a/b",
    "/insider-trading/bhp/news",
    "/insider-trading/BHP/a/b",
    "/insider-trading",
    "/shorts",
    "/dashboard",
    "/admins",
    "/chatroom",
    "/portfolios",
    "/billing-help",
    "/reports",
    "/reports/monthly/2026-05",
    "/stocks/bhp",
    "/ownership/stocks/bhp",
    "/learn",
    "/",
    "/design-system/controls",
  ])("%s gets the gate and nothing else, signed in or out", async (path) => {
    expect(reachedBefore(path)).toBe(false);
    for (const token of [null, { sub: "user" }]) {
      mockGetToken.mockResolvedValue(token as never);
      const cookie = token ? "__Secure-next-auth.session-token=x" : "";
      const response = await middleware(request(path, cookie ? { cookie } : {}));
      expect(response.status).toBe(200);
      expect(response.headers.get("x-middleware-next")).toBe("1");
      expect(response.headers.get("location")).toBeNull();
    }
  });

  it("keeps the older entries' answers where they reached", async () => {
    mockGetToken.mockResolvedValue(null);
    expect(reachedBefore("/developer")).toBe(true);
    const signIn = await middleware(request("/developer"));
    expect(signIn.status).toBe(307);
    expect(signIn.headers.get("location")).toBe(`${ORIGIN}/signin?callbackUrl=%2Fdeveloper`);

    expect(reachedBefore("/insider-trading/bhp")).toBe(true);
    const canonical = await middleware(request("/insider-trading/bhp"));
    expect(canonical.status).toBe(301);
    expect(canonical.headers.get("location")).toBe(`${ORIGIN}/insider-trading/BHP`);
  });
});
