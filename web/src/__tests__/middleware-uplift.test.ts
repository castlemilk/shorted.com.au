/**
 * @jest-environment node
 *
 * The uplift flag at the front door. Off, a request must leave the middleware exactly as it
 * does today: no rewrite, no header, no cookie. On, it is rewritten to the internal page and
 * kept out of the caches that both looks would otherwise share.
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import { isFlagOn } from "~/@/lib/flags/read";
import { UPLIFT_REWRITE_HEADER } from "~/@/lib/uplift/keys";
import { UPLIFT_ROUTES, hasUpliftPage, upliftPathFor } from "~/@/lib/uplift/routes";
import { config, middleware } from "../middleware";

jest.mock("next-auth/jwt", () => ({ getToken: jest.fn() }));
jest.mock("~/@/lib/flags/read", () => ({ isFlagOn: jest.fn() }));

/** The uplift flag, and the switch that takes the register's pages down. */
const readFlag = jest.fn();
let registerOn = true;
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
  registerOn = true;
  jest.mocked(isFlagOn).mockImplementation(async (key, visitor, defer) =>
    key === "politician-interests" ? registerOn : ((await readFlag(key, visitor, defer)) as boolean),
  );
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

  it("decrypts the session token only once on signed-in protected uplift routes", async () => {
    token.mockResolvedValue({ id: "u1", sub: "s1", email: "a@example.com" });
    const response = await visit("/dashboards", SESSION);
    expect(response.status).toBe(200);
    expect(token).toHaveBeenCalledTimes(1);
    expect(readFlag).toHaveBeenCalledWith(
      "web-ui-uplift",
      expect.objectContaining({ email: "a@example.com" }),
      undefined,
    );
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

describe("without the flag, nothing a visitor sends shows the uplift", () => {
  const values = ["uplift", "classic", "reset", "1", "true"];
  it.each(
    values.flatMap((value) => [
      [`/?ui=${value}`, undefined],
      [`/?ui=${value}`, `shorted_ui=${value}`],
      ["/", `shorted_ui=${value}`],
      ["/", `web-ui-uplift=${value}`],
      [`/?web-ui-uplift=${value}`, undefined],
    ]),
  )("%s with the cookie %s", async (path, cookie) => {
    const response = await visit(path!, cookie);
    expect(headersOf(response)).toEqual({ "x-middleware-next": "1" });
    expect(response.cookies.getAll()).toEqual([]);
    expect(readFlag).toHaveBeenCalledTimes(1);
  });

  it("and with it, nothing a visitor sends takes it away", async () => {
    readFlag.mockResolvedValue(true);
    const response = await visit("/?ui=classic", "shorted_ui=classic");
    expect(response.headers.get("x-middleware-rewrite")).toContain("https://shorted.com.au/uplift");
  });
});

describe("with the register of interests switched off, or Flaggr down", () => {
  beforeEach(() => {
    registerOn = false;
  });
  const PAGES = ADDRESSES.filter((path) => path.startsWith("/politicians") && path !== "/politicians/donations");

  it.each(PAGES)("%s does not exist, in either look, and no shared cache keeps that", async (path) => {
    for (const uplift of [false, true]) {
      readFlag.mockResolvedValue(uplift);
      const response = await visit(path);
      expect(response.headers.get("x-middleware-rewrite")).toMatch(/\/_not-a-page\/?(\?|$)/);
      expect(response.headers.get("cloudflare-cdn-cache-control")).toBe("no-store");
    }
  });

  it("asks as nobody, since it is one switch for everyone, and gives a slow Flaggr time", async () => {
    token.mockResolvedValue({ id: "u1", sub: "s1", email: "a@example.com" });
    await visit("/politicians", SESSION);
    expect(isFlagOn).toHaveBeenCalledWith("politician-interests", {}, undefined, 2_000);
  });

  it("leaves every other page alone, the donations one too", async () => {
    expect(PAGES).toHaveLength(6);
    for (const path of ["/", "/politicians/donations", "/shorts/BHP"]) {
      expect(headersOf(await visit(path))).toEqual({ "x-middleware-next": "1" });
    }
  });
});

describe("the internal address", () => {
  it.each(["/uplift", "/uplift/", "/uplift/shorts/BHP", "/uplift?x=1"])(
    "%s is a page that does not exist, flag or no flag",
    async (path) => {
      readFlag.mockResolvedValue(true);
      const response = await visit(path);
      expect(response.headers.get("x-middleware-rewrite")).toMatch(/\/_not-a-page\/?(\?|$)/);
      expect(response.cookies.getAll()).toEqual([]);
    },
  );
});

describe("the rewrite told to next.config", () => {
  // Jest does not read .mjs, so Node does.
  const rules = JSON.parse(
    execFileSync(process.execPath, [
      "--input-type=module",
      "-e",
      'import { upliftRewrites } from "./src/config/uplift-rewrites.mjs"; console.log(JSON.stringify(upliftRewrites()))',
    ], { cwd: path.join(__dirname, "../.."), encoding: "utf8" }),
  ) as Array<{ source: string; destination: string; has: Array<{ type: string; key: string; value: string }> }>;

  it("has one rule for every page with a parameter, and each needs the middleware's header", () => {
    expect(rules).toHaveLength(UPLIFT_ROUTES.filter(({ route }) => route.includes("[")).length);
    for (const { source, destination, has } of rules) {
      expect(destination).toBe(`/uplift${source}`);
      expect(has).toEqual([{ type: "header", key: UPLIFT_REWRITE_HEADER, value: "1" }]);
    }
  });

  it("covers only addresses the middleware sees, so no visitor can send the header past it", () => {
    for (const { source } of rules) {
      const address = source.replace(/:\w+\*?/g, "opengraph-image-1");
      expect([source, unstable_doesMiddlewareMatch({ config, url: address })]).toEqual([source, true]);
    }
  });

  it("is set on a request sent to the uplift, and taken off one that arrives with it", async () => {
    const forwarded = `x-middleware-request-${UPLIFT_REWRITE_HEADER}`;
    readFlag.mockResolvedValue(true);
    expect((await visit("/")).headers.get(forwarded)).toBe("1");

    readFlag.mockResolvedValue(false);
    const request = new NextRequest("https://shorted.com.au/");
    request.headers.set(UPLIFT_REWRITE_HEADER, "1");
    const response = await middleware(request);
    expect(response.headers.get("x-middleware-next")).toBe("1");
    expect(response.headers.get("x-middleware-override-headers") ?? "").not.toContain(UPLIFT_REWRITE_HEADER);
    expect(response.headers.has("x-middleware-override-headers")).toBe(true);
  });
});
