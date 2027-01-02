import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";

import isrPages from "../isr-pages.json";
import isrShellPages from "../isr-shell-pages.json";

// The shell subset is the pages whose empty-at-build render is a user-visible
// shell, so they need a RE-PRIME after the post-promote revalidate, not just an
// invalidate. It used to be expressed as `isrPages.slice(0, 5)`. That was correct only
// while nobody reordered or prepended an entry in isr-pages.json, and nothing
// pinned that. These tests make the coupling explicit instead of positional.

describe("isr-shell-pages.json", () => {
  it("is a non-empty array of /-prefixed paths", () => {
    expect(Array.isArray(isrShellPages)).toBe(true);
    expect(isrShellPages.length).toBeGreaterThan(0);
    for (const path of isrShellPages) {
      expect(typeof path).toBe("string");
      expect(path.startsWith("/")).toBe(true);
    }
  });

  // A shell page not in the full inventory would be re-primed but never
  // revalidated post-promote, so it would be re-primed from a stale shell.
  it("is a subset of the full ISR inventory", () => {
    const all = new Set(isrPages as string[]);
    const orphans = (isrShellPages as string[]).filter((p) => !all.has(p));
    expect(orphans).toEqual([]);
  });

  it("has no duplicates", () => {
    expect(new Set(isrShellPages as string[]).size).toBe(isrShellPages.length);
  });

  // Guards the specific regression this file replaces: the subset must not
  // silently change when isr-pages.json is reordered. Naming them here means a
  // reorder can never quietly re-point the warm set at different pages.
  it("names the shell pages explicitly", () => {
    expect(isrShellPages).toEqual([
      "/market",
      "/market-moves",
      "/housing",
      "/economy",
      "/compare",
      "/industry",
      "/price-drops",
      "/themes",
      "/strategies",
      "/housing/nsw/council",
      "/housing/vic/council",
      "/housing/qld/council",
      "/housing/sa/council",
      "/housing/wa/council",
      "/housing/tas/council",
      "/housing/nt/council",
      "/housing/act/council",
      "/ownership",
      "/ownership/notices",
      "/ownership/traders/australia",
      "/ownership/stocks",
      "/ownership/map",
      "/ownership/connections",
      "/ownership/activity",
      "/ownership/funds",
      "/ownership/holders",
      "/ownership/changes",
    ]);
  });
});

// /themes/[slug] builds as a deliberately-empty static shell (skipForBuild)
// that the post-promote sweep fills. A theme present in the registry but
// missing from isr-pages.json ships every deploy as an empty page until its
// first natural revalidation: exactly what happened on the feature's launch
// deploy (2026-08-25). The slug list lives in the registry; this pins the
// sweep inventory to it.
describe("theme pages in the ISR sweep inventory", () => {
  it("covers /themes and every registry slug", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { THEME_SLUGS } = require("~/@/lib/themes/registry") as {
      THEME_SLUGS: string[];
    };
    const all = new Set(isrPages as string[]);
    expect(all.has("/themes")).toBe(true);
    const missing = THEME_SLUGS.filter((slug) => !all.has(`/themes/${slug}`));
    expect(missing).toEqual([]);
  });
});

// /strategies and /strategies/[strategy] build as the same deliberately-empty static
// shells as the themes (getStrategyPicks skips at build), so every strategy in
// the registry must be in the post-promote sweep or it ships each deploy empty
// until its first natural revalidation.
describe("stock picker pages in the ISR sweep inventory", () => {
  it("covers /strategies and every registry strategy", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { STRATEGY_SLUGS } = require("~/@/lib/strategies/registry") as {
      STRATEGY_SLUGS: string[];
    };
    const all = new Set(isrPages as string[]);
    expect(all.has("/strategies")).toBe(true);
    const missing = STRATEGY_SLUGS.filter((slug) => !all.has(`/strategies/${slug}`));
    expect(missing).toEqual([]);
  });

  it("covers the rules changelog, so the post-promote sweep refreshes it", () => {
    const all = new Set(isrPages as string[]);
    expect(all.has("/strategies/changelog")).toBe(true);
  });

  // Every enabled profile tab with its own route (Rules, Signals) builds as the
  // same empty shell, so each one must be in the sweep for every strategy.
  it("covers every enabled profile tab's route for every strategy", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { STRATEGY_SLUGS } = require("~/@/lib/strategies/registry") as {
      STRATEGY_SLUGS: string[];
    };
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { enabledStrategyTabs } = require("~/@/lib/strategies/strategy-tabs") as {
      enabledStrategyTabs: () => ReadonlyArray<{ segment: string }>;
    };
    const all = new Set(isrPages as string[]);
    const routes = STRATEGY_SLUGS.flatMap((slug) =>
      enabledStrategyTabs()
        .filter((tab) => tab.segment !== "")
        .map((tab) => `/strategies/${slug}/${tab.segment}`),
    );
    expect(routes).toContain("/strategies/canslim/rules");
    expect(routes.filter((route) => !all.has(route))).toEqual([]);
  });
});

// Housing ranking pages deliberately skip their live state read at build time
// and depend on the post-promote sweep to fill the hourly ISR cache. Keep the
// deployment inventory coupled to the registry so adding the 41st route cannot
// repeat the themes launch regression.
describe("housing ranking pages in the ISR sweep inventory", () => {
  it("covers /housing/rankings and every registry slug", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { HOUSING_RANKING_SLUGS } =
      require("~/@/lib/housing-rankings/registry") as {
        HOUSING_RANKING_SLUGS: string[];
      };
    const all = new Set(isrPages as string[]);
    expect(all.has("/housing/rankings")).toBe(true);
    const missing = HOUSING_RANKING_SLUGS.filter(
      (slug) => !all.has(`/housing/rankings/${slug}`),
    );
    expect(missing).toEqual([]);
  });
});

// Capital pages also render an intentionally uncached empty state when the
// build skips its live ABS-series reads. Couple the post-promote sweep to the
// registry so every new capital route is primed alongside the hub.
describe("capital housing pages in the ISR sweep inventory", () => {
  it("covers /housing/capitals and every registry slug", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { CAPITAL_SLUGS } = require("~/@/lib/housing/capitals") as {
      CAPITAL_SLUGS: string[];
    };
    const all = new Set(isrPages as string[]);
    expect(all.has("/housing/capitals")).toBe(true);
    const missing = CAPITAL_SLUGS.filter(
      (slug) => !all.has(`/housing/capitals/${slug}`),
    );
    expect(missing).toEqual([]);
  });
});

// The council index pages build as empty shells under SKIP_STATIC_GENERATION
// (listCouncils skips at build), so an invalidate alone would hand the first
// post-deploy visitor "Council data is loading" (stale-while-revalidate serves
// the shell once). They are in BOTH sets: the post-promote sweep inventory and
// the shell re-prime. The hourly repair invalidates only confirmed empty shells; healthy pages
// retain their ISR TTL. bailOnEmptyRender caps a runtime empty render at 60s.
describe("council index pages in the ISR sweep and shell re-prime", () => {
  it("covers /housing/<state>/council for all eight states", () => {
    const all = new Set(isrPages as string[]);
    const shells = new Set(isrShellPages as string[]);
    for (const st of ["nsw", "vic", "qld", "sa", "wa", "tas", "nt", "act"]) {
      expect(all.has(`/housing/${st}/council`)).toBe(true);
      expect(shells.has(`/housing/${st}/council`)).toBe(true);
    }
  });
});

// Keep the full operational inventory, including the profile routes needed for
// an explicit takedown. The automatic post-promote selector excludes profiles
// and page-scopes state indexes; those profiles generate on demand.
describe("state, suburb, industry and editorial routes in the ISR sweep inventory", () => {
  it("covers the eight state indexes and the dynamic routes", () => {
    const all = new Set(isrPages as string[]);
    for (const st of ["nsw", "vic", "qld", "sa", "wa", "tas", "nt", "act"]) {
      expect(all.has(`/housing/${st}`)).toBe(true);
    }
    for (const pattern of [
      "/housing/[state]/[suburb]",
      "/housing/[state]/council/[slug]",
      "/industry-intelligence",
      "/industry/[slug]",
      "/blog",
      "/news",
      "/news/[slug]",
    ]) {
      expect(all.has(pattern)).toBe(true);
    }
  });

  it("has no duplicates in the full inventory", () => {
    expect(new Set(isrPages as string[]).size).toBe(isrPages.length);
  });
});

// Rendered per request until 2026-10-21, so they never had a build render to
// replace. Now static ISR, each is built once and kept for its revalidate:
// /housing/calculators builds with the hard-coded $1,000,000 default
// (getHousingOverview skips at build, and bailOnEmptyRender no-ops there)
// under copy that calls it the national mean; /shorts and /battlegrounds read
// at build, so they ship empty only when the build cannot reach the API. The
// post-promote sweep replaces the build render on its first request.
describe("pages moved to static ISR in the sweep inventory", () => {
  it.each(["/housing/calculators", "/shorts", "/battlegrounds"])("lists %s", (page) => {
    expect(new Set(isrPages as string[]).has(page)).toBe(true);
  });
});

// A listed path containing "[" is expired as revalidatePath(pattern, "page")
// (api/revalidate/route.ts), which matches a route by its file path: every
// page that route renders, and nothing at all for a pattern naming no page.
const isDynamicSegment = (segment: string) => /^\[\w+\]$/.test(segment);
const isSwept = (path: string) =>
  (isrPages as string[]).some((entry) => {
    if (entry === path) return true;
    const pattern = entry.split("/");
    const segments = path.split("/");
    return (
      pattern.some(isDynamicSegment) &&
      pattern.length === segments.length &&
      pattern.every((segment, i) => isDynamicSegment(segment) || segment === segments[i])
    );
  });

describe("dynamic routes in the ISR sweep inventory", () => {
  it("names a page file for every pattern", () => {
    const patterns = (isrPages as string[]).filter((path) => path.includes("["));
    const appDir = join(__dirname, "..", "..", "app");
    expect(patterns.filter((pattern) => !existsSync(join(appDir, ...pattern.split("/"), "page.tsx")))).toEqual([]);
  });
});

// /economy/[state]/[topic] prerenders every published state/topic pair
// (generateStaticParams maps PUBLISHED_ECONOMY_TOPIC_PAIRS, as its page test
// pins), and each builds with no series: getEconomyTopicSnapshot skips at
// build and bailOnEmptyRender no-ops there. So every promote shipped the 70
// topic pages empty for their hour, though /economy and every state page link
// them. One pattern sweeps them all, whatever the registry publishes next.
describe("economy topic pages in the ISR sweep inventory", () => {
  it("sweeps every published state/topic pair", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { PUBLISHED_ECONOMY_TOPIC_PAIRS } = require("~/@/lib/economy/topics") as {
      PUBLISHED_ECONOMY_TOPIC_PAIRS: Array<{ state: string; topic: string }>;
    };
    expect(PUBLISHED_ECONOMY_TOPIC_PAIRS.length).toBeGreaterThan(0);
    const unswept = PUBLISHED_ECONOMY_TOPIC_PAIRS.map(({ state, topic }) => `/economy/${state}/${topic}`).filter(
      (path) => !isSwept(path),
    );
    expect(unswept).toEqual([]);
  });
});

// The ownership hub builds with no data (getOwnershipOverview and
// listInstitutions skip at build, and bailOnEmptyRender no-ops there), so every
// promote shipped "Ownership data is not available yet" for its hour while
// sitemap-ownership.xml listed the hub with a lastmod. Its empty state now
// draws the data-isr-shell marker, so it is in both the sweep and shell re-prime.
describe("the ownership hub in the ISR sweep and shell re-prime", () => {
  it("lists /ownership in both sets", () => {
    expect(isrPages).toContain("/ownership");
    expect(isrShellPages).toContain("/ownership");
  });
});

// The explorer's two list pages read the API through the same actions as the island.
// Those actions skip at build, so each builds as a shell that draws the marker.
// Listing them in both sets lets the warm-cache repair re-prime them after a promote.
describe("the ownership explorer pages in the sweep and the shell re-prime", () => {
  it.each(["/ownership/notices", "/ownership/stocks", "/ownership/traders/australia"])("lists %s in both sets", (page) => {
    expect(isrPages).toContain(page);
    expect(isrShellPages).toContain(page);
  });
});

// The six workspace pages (spec 14.3) read through the desk's loaders, so their build renders are
// shells. Each is listed in the post-promote sweep AND in the shell re-prime (spec 14.7): the warm
// call reads the shell list eight at a time, so 23 shells take three batches, a worst case of
// 120 s under the callers' 145 s (warm-cache/__tests__/budget.test.ts).
describe("the workspace pages in the sweep and the shell re-prime", () => {
  it.each([
    "/ownership/map",
    "/ownership/connections",
    "/ownership/activity",
    "/ownership/funds",
    "/ownership/holders",
    "/ownership/changes",
  ])("lists %s in both sets", (page) => {
    expect(isrPages).toContain(page);
    expect(isrShellPages).toContain(page);
  });
});

// A shell page's empty render is user-visible. bailOnEmptyRender caps one
// rendered at RUNTIME (a failed or empty read) at 60 s, so it heals on the next
// visit by itself. That leaves only the build's deliberately empty prerender,
// which the deploy re-primes (/api/static-pages/warm-cache?mode=deploy, then
// mode=repair). The scheduled sweep (web/vercel.json) is the backstop for a
// failed re-prime, and it runs every six hours, not every hour, only because
// every page here carries the guard.
describe("every shell page heals a runtime empty render by itself", () => {
  const app = join(__dirname, "../../app");
  const route = (path: string) => path.replace(/^\/housing\/[a-z]+\/council$/, "/housing/[state]/council");
  const read = (path: string) => {
    const file = [`${path}.ts`, `${path}.tsx`].find((name) => existsSync(name));
    return file ? readFileSync(file, "utf8") : "";
  };
  // Both looks read through a loader beside the current page, so the guard may sit there.
  const guarded = (page: string, siblings: string) => {
    const source = readFileSync(page, "utf8");
    const loaders = Array.from(source.matchAll(/from "(?:\.|~\/app\/[^"]*?)\/([\w-]+)"/g), ([, name]) =>
      read(join(siblings, name!)),
    );
    return [source, ...loaders].some((text) => /await bailOnEmptyRender\(\)/.test(text));
  };

  it.each(isrShellPages as string[])("%s calls bailOnEmptyRender", (path) => {
    const folder = join(app, route(path));
    expect(guarded(join(folder, "page.tsx"), folder)).toBe(true);
  });

  it.each(isrShellPages as string[])("%s calls it in the uplift too", (path) => {
    const page = ["(home)", "(pages)", "(kept)", "."]
      .map((group) => join(app, "uplift", group, route(path), "page.tsx"))
      .find((file) => existsSync(file));
    if (!page) return; // No uplift page: the flag leaves this address alone.
    const current = join(app, route(path));
    const text = readFileSync(page, "utf8");
    const reexports = text.includes(`from "~/app${route(path).replace(/\/$/, "")}/page"`);
    expect(guarded(page, current) || reexports).toBe(true);
  });
});

// The Squeeze Radar and its sister pages were built empty, as every live-data page is, and named
// in no list, so after each release they said "no stocks" for up to six hours. This finds such a
// page by itself: one that guards its own empty render is one the build leaves empty.
describe("pages the build leaves empty", () => {
  const app = join(__dirname, "../../app");
  const routes = (readdirSync(app, { recursive: true }) as string[])
    .filter((file) => file.endsWith(`${sep}page.tsx`) && !file.startsWith(`uplift${sep}`))
    .filter((file) => readFileSync(join(app, file), "utf8").includes("await bailOnEmptyRender()"))
    .map((file) => `/${relative(app, join(app, file, "..")).split(sep).filter((part) => !part.startsWith("(")).join("/")}`)
    // A pattern such as /themes/[slug] is listed page by page, above.
    .filter((route) => !route.includes("["));

  it("finds them", () => {
    expect(routes).toContain("/squeeze-radar");
    expect(routes.length).toBeGreaterThan(20);
  });

  it.each(routes)("%s is refreshed after a release", (route) => {
    expect(isrPages).toContain(route);
  });
});
