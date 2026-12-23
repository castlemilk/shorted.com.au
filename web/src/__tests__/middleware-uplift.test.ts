/**
 * @jest-environment node
 *
 * The uplift flag at the front door. Off, a request must leave the middleware exactly as it
 * does today: no rewrite, no header, no cookie. On, it is rewritten to the internal page and
 * kept out of the caches that both looks would otherwise share.
 */
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { readBooleanFlag } from "~/@/lib/uplift/flaggr";
import { UPLIFT_ROUTES, hasUpliftPage, upliftPathFor } from "~/@/lib/uplift/routes";
import { config, middleware } from "../middleware";

jest.mock("next-auth/jwt", () => ({ getToken: jest.fn() }));
jest.mock("~/@/lib/uplift/flaggr", () => ({ readBooleanFlag: jest.fn() }));

const readFlag = jest.mocked(readBooleanFlag);
const token = jest.mocked(getToken);
const SESSION = "__Secure-next-auth.session-token=abc";
const visit = (path: string, cookie?: string) => {
  const request = new NextRequest(`https://shorted.com.au${path}`);
  // Set here and not as a header: the suite's stand-in for Request drops the ones it is given.
  if (cookie) {
    const [name = "", value = ""] = cookie.split("=");
    request.cookies.set(name, value);
  }
  return middleware(request);
};
/** An address for a route: each `[param]` filled in with one of its kind. */
const SAMPLE: Record<string, string> = { stockCode: "BHP" };
const addressOf = (route: string) =>
  route.replace("/[[...node]]", "").replace(/\[(\w+)\]/g, (_, name: string) => SAMPLE[name] ?? "sample");
const ADDRESSES = UPLIFT_ROUTES.map(({ route }) => addressOf(route));
/** Pages that send a signed-out visitor to sign in, before the look is decided. */
const SIGNED_IN = /^\/(dashboards|portfolio|admin|developer|chat|billing)(\/|$)/;
const headersOf = (response: Response) => Object.fromEntries(response.headers.entries());

beforeEach(() => {
  jest.clearAllMocks();
  process.env.NODE_ENV = "production";
  readFlag.mockResolvedValue(false);
});

describe("with the flag off", () => {
  it("changes nothing about the home page", async () => {
    const response = await visit("/");
    expect(headersOf(response)).toEqual({ "x-middleware-next": "1" });
    expect(response.cookies.getAll()).toEqual([]);
  });

  it.each(ADDRESSES.filter((path) => !SIGNED_IN.test(path)))(
    "adds nothing to %s, signed in or out",
    async (path) => {
      for (const cookie of [undefined, SESSION]) {
        token.mockResolvedValue(cookie ? { id: "u1", sub: "s1" } : null);
        const response = await visit(path, cookie);
        expect(headersOf(response)).toEqual({ "x-middleware-next": "1" });
      }
    },
  );

  it("does not ask about the flag on a page with no uplift version", async () => {
    await visit("/admin", SESSION);
    await visit("/embed/chart");
    expect(readFlag).not.toHaveBeenCalled();
  });

  it.each(["/dashboards", "/portfolio"])("still sends a signed-out visitor from %s to sign in", async (path) => {
    token.mockResolvedValue(null);
    const response = await visit(path);
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toContain("/signin");
  });
});

describe("with the flag on", () => {
  beforeEach(() => readFlag.mockResolvedValue(true));

  it("serves the uplift page at the same address", async () => {
    const response = await visit("/?utm_source=x");
    expect(response.headers.get("x-middleware-rewrite")).toBe(
      "https://shorted.com.au/uplift?utm_source=x",
    );
    expect(response.headers.get("x-flaggr-flags")).toBe("web-ui-uplift=true");
    expect(response.headers.get("x-robots-tag")).toBeNull();
    expect(response.cookies.getAll()).toEqual([]);
  });

  it("keeps it out of Cloudflare, which would hand it to a visitor without the flag", async () => {
    const response = await visit("/");
    expect(response.headers.get("cloudflare-cdn-cache-control")).toBe("no-store");
  });
});

describe("the matcher", () => {
  const runs = (url: string, headers: Record<string, string> = {}) =>
    unstable_doesMiddlewareMatch({ config, url, headers });

  it.each(ADDRESSES)("covers %s, on a page load and on a navigation inside the site", (path) => {
    expect([path, hasUpliftPage(path)]).toEqual([path, true]);
    for (const headers of [{}, { rsc: "1" }, { "next-action": "7f00aa" }]) {
      expect(runs(path, headers)).toBe(true);
      expect(runs(upliftPathFor(path), headers)).toBe(true);
    }
  });

  it("still covers everything it did before the uplift", () => {
    for (const path of [
      "/shorts.v1alpha1.MarketService/GetTopShorts",
      "/register.v1.RegisterService/ListPoliticians",
      "/api/stocks/BHP",
      "/api/algolia/search",
      "/edge/v1/top-shorts",
      "/api/stripe/checkout",
      "/chat.v1.ChatService/SendMessage",
      "/dashboards/x",
      "/portfolio/x",
      "/admin/x",
      "/developer",
      "/chat/x",
      "/billing/x",
      "/shorts/bhp/financials",
      "/insider-trading/bhp",
      "/reports/weekly/2026-W29",
    ]) {
      expect([path, runs(path)]).toEqual([path, true]);
    }
  });

  // These would be redirected if the middleware ran on them, and are 404s today.
  it.each(["/developer/keys", "/insider-trading/bhp/news", "/embed/chart", "/robots.txt", "/_next/image"])(
    "stays off %s",
    (path) => {
      expect(runs(path)).toBe(false);
    },
  );
});

describe("who is asked about", () => {
  it("is nobody without a session, and the token is not read", async () => {
    await visit("/", "theme=dark");
    expect(readFlag).toHaveBeenCalledWith("web-ui-uplift", {}, undefined);
    expect(token).not.toHaveBeenCalled();
  });

  it.each([SESSION, "__Secure-next-auth.session-token.0=abc"])(
    "is the signed-in member (%s)",
    async (cookie) => {
      token.mockResolvedValue({ id: "u1", sub: "s1", email: "a@example.com" });
      await visit("/", cookie);
      expect(readFlag).toHaveBeenCalledWith(
        "web-ui-uplift",
        { userId: "u1", email: "a@example.com" },
        undefined,
      );
    },
  );

  it("is nobody when the session cannot be read, and the page still loads", async () => {
    token.mockRejectedValue(new Error("bad token"));
    const response = await visit("/", SESSION);
    expect(readFlag).toHaveBeenCalledWith("web-ui-uplift", {}, undefined);
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });
});

describe("the preview link", () => {
  it("remembers the choice in one browser and drops it from the address", async () => {
    const response = await visit("/?ui=uplift&utm_source=x");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe("https://shorted.com.au/?utm_source=x");
    expect(response.cookies.get("shorted_ui")).toMatchObject({
      value: "uplift",
      httpOnly: true,
      secure: true,
      sameSite: "lax",
      path: "/",
    });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("shows the uplift to that browser without Flaggr, and to no search engine", async () => {
    const response = await visit("/", "shorted_ui=uplift");
    expect(response.headers.get("x-middleware-rewrite")).toBe("https://shorted.com.au/uplift");
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
    expect(readFlag).not.toHaveBeenCalled();
  });

  it("is undone by ?ui=reset", async () => {
    const response = await visit("/?ui=reset", "shorted_ui=uplift");
    expect(response.headers.get("location")).toBe("https://shorted.com.au/");
    expect(response.cookies.get("shorted_ui")?.value).toBe("");
  });

  it("keeps today's look for a browser that asks for it, whatever the flag says", async () => {
    readFlag.mockResolvedValue(true);
    const choice = await visit("/?ui=classic");
    expect(choice.cookies.get("shorted_ui")?.value).toBe("classic");
    const response = await visit("/", "shorted_ui=classic");
    expect(headersOf(response)).toEqual({ "x-middleware-next": "1" });
    expect(readFlag).not.toHaveBeenCalled();
  });

  it("ignores any other value", async () => {
    const response = await visit("/?ui=dark");
    expect(headersOf(response)).toEqual({ "x-middleware-next": "1" });
  });
});

describe("the internal address", () => {
  it.each(["/uplift", "/uplift/", "/uplift/shorts/BHP", "/uplift?ui=uplift"])(
    "%s is a page that does not exist, flag or no flag",
    async (path) => {
      readFlag.mockResolvedValue(true);
      const response = await visit(path, "shorted_ui=uplift");
      expect(response.headers.get("x-middleware-rewrite")).toMatch(/\/_not-a-page\/?(\?|$)/);
      expect(response.cookies.getAll()).toEqual([]);
    },
  );
});
