/**
 * The crawl policy robots.txt states, group by group.
 *
 * Measured in Cloudflare zone analytics over the 7 days to 2026-11-07: AI
 * crawlers were 107k requests and AI search 77k, Baidu 109k on its own, and
 * the AI group's `Allow: /` was a prefix of every path, so the forty allows
 * under it changed nothing. The group now ends with `Disallow: /`, the
 * homepage is `/$`, the group carries a Crawl-delay, the parameterised views
 * are disallowed for everyone, and the steered crawlers get one page.
 */
import { GET } from "../route";
import { DATA_LICENCE_PATH, STEERED_CRAWLERS } from "~/@/lib/seo/crawl-policy";
import { groupFor, isAllowed, parseRobotsGroups, type RobotsGroup } from "../robots-groups";

describe("robots.txt crawl policy", () => {
  let groups: RobotsGroup[];
  let everyone: RobotsGroup;
  let ai: RobotsGroup;
  let steered: RobotsGroup;

  beforeAll(async () => {
    groups = parseRobotsGroups(await GET().text());
    everyone = groupFor(groups, "*")!;
    ai = groupFor(groups, "GPTBot")!;
    steered = groupFor(groups, "Baiduspider")!;
  });

  it("has one group for everyone, one for the AI crawlers and one for the steered crawlers", () => {
    expect(groups).toHaveLength(3);
    expect(everyone.agents).toEqual(["*"]);
    expect(ai.agents).toEqual([
      "OAI-SearchBot", "GPTBot", "ChatGPT-User", "Google-Extended",
      "PerplexityBot", "ClaudeBot", "anthropic-ai", "CCBot",
    ]);
    expect(steered.agents).toEqual(STEERED_CRAWLERS);
  });

  it("closes the AI group with Disallow: / and allows the homepage as /$ only", () => {
    expect(ai.disallows[ai.disallows.length - 1]).toBe("/");
    expect(ai.allows).toContain("/$");
    expect(ai.allows).not.toContain("/");
    // The `*` group keeps the bare allow: search engines read everything.
    expect(everyone.allows).toContain("/");
    expect(everyone.disallows).not.toContain("/");
  });

  it("lets the AI group read the content sections and nothing else", () => {
    for (const path of [
      "/",
      "/shorts",
      "/shorts/BHP",
      "/shorts/BHP/financials",
      "/top",
      "/compare",
      "/industry",
      "/reports",
      "/glossary",
      "/learn",
      "/blog",
      "/blog/some-post",
      "/methodology",
      "/about",
      "/press",
      "/pricing",
      "/price-drops",
      "/market-moves",
      "/industry-intelligence",
      "/pulse",
      "/pulse/digest",
      "/housing/nsw/bondi",
      "/ownership/stocks/BHP",
      "/strategies/canslim",
      "/docs/api",
      "/llms.txt",
    ]) {
      expect({ path, allowed: isAllowed(ai, path) }).toEqual({ path, allowed: true });
    }
    for (const path of [
      "/chart/BHP",
      "/chart/BHP/image",
      "/signin",
      "/embed/chart",
      "/_next/image?url=x",
      "/shorts.v1alpha1.StockService/GetStock",
      "/strategies/my",
    ]) {
      expect({ path, allowed: isAllowed(ai, path) }).toEqual({ path, allowed: false });
    }
  });

  it("allows MCP discovery without opening the rest of the API", () => {
    for (const agent of ["Googlebot", ...ai.agents]) {
      const group = groupFor(groups, agent)!;
      expect(isAllowed(group, "/api/mcp/mcp")).toBe(true);
      expect(isAllowed(group, "/api/auth/session")).toBe(false);
      expect(isAllowed(group, "/api/mcp-other/mcp")).toBe(false);
    }
    expect(isAllowed(steered, "/api/mcp/mcp")).toBe(false);
  });

  it("blocks gated roots, nested pages, and their query variants without matching unrelated prefixes", () => {
    for (const group of [everyone, ai]) {
      for (const root of ["/admin", "/alerts", "/billing", "/chat", "/dashboards", "/developer", "/portfolio"]) {
        for (const suffix of ["", "/settings", "?return=here"]) {
          const path = root + suffix;
          expect({ path, allowed: isAllowed(group, path) }).toEqual({ path, allowed: false });
        }
      }
    }
    for (const path of ["/portfolios", "/billing-guide", "/docs/developers", "/shorts", "/methodology", "/reports", "/_next/static/css/app.css"]) {
      expect(isAllowed(everyone, path)).toBe(true);
    }
  });

  it("asks the AI group for a crawl delay", () => {
    expect(ai.crawlDelay).toBe(5);
    expect(everyone.crawlDelay).toBeUndefined();
  });

  it("disallows the parameterised views for everyone", () => {
    for (const query of ["sel", "status", "sort", "window", "director", "issuer", "name"]) {
      for (const group of [everyone, ai]) {
        expect(group.disallows).toContain(`/*?${query}=`);
      }
      for (const group of [everyone, ai]) {
        for (const section of ["/ownership/map", "/strategies/canslim"]) {
          for (const prefix of ["?", "?view=holdings&"]) {
            const path = `${section}${prefix}${query}=x`;
            expect({ path, allowed: isAllowed(group, path) }).toEqual({ path, allowed: false });
          }
        }
        expect(isAllowed(group, `/ownership/map?keep_${query}=x`)).toBe(true);
      }
    }
    // The chart share links carry period and view and must stay fetchable.
    expect(isAllowed(everyone, "/chart/WBT?view=short&period=3m")).toBe(true);
    expect(isAllowed(everyone, "/strategies/canslim")).toBe(true);
  });

  it("gives a steered crawler the data-licence page and nothing else", () => {
    expect(steered.allows).toEqual([DATA_LICENCE_PATH]);
    expect(steered.disallows).toEqual(["/"]);
    expect(isAllowed(steered, DATA_LICENCE_PATH)).toBe(true);
    expect(isAllowed(steered, "/")).toBe(false);
    expect(isAllowed(steered, "/housing/nsw")).toBe(false);
    // The group is reached by its own token, not the AI list.
    for (const agent of STEERED_CRAWLERS) {
      expect(groupFor(groups, agent)).toBe(steered);
    }
  });

  it("points at the data-licence page from the header comment", async () => {
    const body = await GET().text();
    expect(body).toContain(`https://shorted.com.au${DATA_LICENCE_PATH}`);
  });
});
