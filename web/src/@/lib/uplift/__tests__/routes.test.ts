/**
 * An uplift page exists in three places: its file under app/uplift/, its entry in
 * UPLIFT_ROUTES and its matcher in middleware.ts, which Next reads at build time and so
 * cannot be derived. Any one of them missing either hides the page or, worse, sends a
 * visitor with the flag to a 404.
 */
import { existsSync, readFileSync, readdirSync } from "fs";
import path from "path";
import { config } from "~/middleware";
import { NEW_PAGES, UPLIFT_ROUTES, hasUpliftPage, isUpliftPath, upliftPathFor } from "../routes";

jest.mock("next-auth/jwt", () => ({ getToken: jest.fn() }));

/** Old addresses that only redirect, and that a `[param]` page of the uplift matches. */
const SENT_ON = ["/housing/drops"];
const APP_DIR = path.resolve(__dirname, "../../../../app");

function pagesUnder(dir: string, route = ""): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isFile()) return entry.name === "page.tsx" ? [route || "/"] : [];
    if (entry.name.startsWith("_")) return [];
    const isGroup = entry.name.startsWith("(");
    return pagesUnder(path.join(dir, entry.name), isGroup ? route : `${route}/${entry.name}`);
  });
}

describe("uplift routes", () => {
  it("lists exactly the pages under app/uplift/", () => {
    expect(pagesUnder(path.join(APP_DIR, "uplift")).sort()).toEqual(
      UPLIFT_ROUTES.map(({ route }) => route).sort(),
    );
  });

  it("has a current page behind every uplift page, for the flag to fall back to, but for the new ones", () => {
    const missing = UPLIFT_ROUTES.map(({ route }) => route).filter(
      (route) => !existsSync(path.join(APP_DIR, route, "page.tsx")),
    );
    expect(missing.sort()).toEqual([...NEW_PAGES].sort());
  });

  // `/housing/drops` was one: the redesign took it for a state and answered "not found".
  it("takes no address that has a page of its own today, but for those its page sends on", () => {
    const own = pagesUnder(APP_DIR).filter((route) => !route.startsWith("/uplift") && !route.includes("["));
    const listed = new Set(UPLIFT_ROUTES.map(({ route }) => route));
    expect(own.length).toBeGreaterThan(80);
    expect(own.filter((route) => hasUpliftPage(route) && !listed.has(route))).toEqual(SENT_ON);
    const state = readFileSync(path.join(APP_DIR, "uplift/(pages)/housing/[state]/page.tsx"), "utf8");
    expect(state).toContain('OLD_DROPS = "drops"');
    expect(state).toContain('if (state === OLD_DROPS) permanentRedirect("/price-drops")');
  });

  it("runs the middleware on every uplift page and on the internal tree", () => {
    for (const { matcher } of UPLIFT_ROUTES) expect(config.matcher).toContain(matcher);
    expect(config.matcher).toEqual(expect.arrayContaining(["/uplift", "/uplift/:path*"]));
  });

  it("matches the home page and a list, and nothing near them", () => {
    expect([hasUpliftPage("/"), hasUpliftPage("/top")]).toEqual([true, true]);
    for (const other of ["/top/x", "/uplift", "/index", "//"]) expect(hasUpliftPage(other)).toBe(false);
  });

  it("matches a stock's page and its tabs, and no picture or unknown tab beside them", () => {
    for (const page of [
      "/shorts/BHP",
      "/shorts/bhp",
      "/shorts/BHP/short-interest",
      "/shorts/BHP/news",
      "/shorts/BHP/community",
      "/shorts/BHP/community/abc123",
    ]) {
      expect([page, hasUpliftPage(page)]).toEqual([page, true]);
    }
    for (const other of [
      "/shorts/opengraph-image-1a2b",
      "/shorts/BHP/opengraph-image-1a2b",
      "/shorts/BHP/nothing",
      "/shorts/BHP/news/x",
    ]) {
      expect([other, hasUpliftPage(other)]).toEqual([other, false]);
    }
  });

  it("maps a public path to the internal one, and knows the internal ones", () => {
    expect(upliftPathFor("/")).toBe("/uplift");
    expect(upliftPathFor("/shorts/BHP")).toBe("/uplift/shorts/BHP");
    expect(isUpliftPath("/uplift")).toBe(true);
    expect(isUpliftPath("/uplift/shorts/BHP")).toBe(true);
    expect(isUpliftPath("/uplifting")).toBe(false);
  });
});
