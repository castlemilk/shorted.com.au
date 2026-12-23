import { FOOTER_COLUMNS, footerColumns } from "../site-nav-data";

/**
 * The uplift's footer data. Every destination the header and footer linked
 * before the redesign keeps a crawlable sitewide link (the uplift header's
 * menus are hidden until opened), and the release smoke clicks the first
 * visible link named /top shorted/i and expects /top.
 */
const hrefs = FOOTER_COLUMNS.flatMap((c) => c.links.map((l) => l.href));

it("leads the footer's columns with a Top shorted link to /top", () => {
  const first = FOOTER_COLUMNS[0]?.links[0];
  expect(first?.title).toMatch(/top shorted/i);
  expect(first?.href).toBe("/top");
});

it("keeps every destination today's header and footer link", () => {
  const before = [
    "/top", "/screener", "/strategies", "/battlegrounds", "/housing", "/economy", "/politicians",
    "/industry-intelligence", "/squeeze-radar", "/capital-raisings", "/short-flow", "/cash-runway",
    "/features", "/pulse", "/pulse/digest", "/calculators", "/templates", "/dashboards", "/chat",
    "/reports", "/statistics", "/scans", "/ownership", "/ownership/traders/australia", "/news",
    "/portfolio", "/about", "/technology", "/metrics", "/blog", "/strategies/short-backtest", "/themes",
    "/market", "/learn", "/glossary", "/faq", "/compare", "/insider-trading", "/directory",
    "/seasonality", "/pricing", "/press", "/data", "/roadmap", "/terms", "/privacy", "/disclaimer",
    "/methodology", "/docs/api",
  ];
  expect(before.filter((href) => !hrefs.includes(href))).toEqual([]);
});

it("links each destination once", () => {
  expect(new Set(hrefs).size).toBe(hrefs.length);
});

it("drops politicians when the takedown switch is off", () => {
  const off = footerColumns(false).flatMap((c) => c.links.map((l) => l.href));
  expect(off).not.toContain("/politicians");
  expect(off).toHaveLength(hrefs.length - 1);
});
