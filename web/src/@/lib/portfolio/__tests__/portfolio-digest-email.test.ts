import { renderPortfolioDigestEmail } from "../portfolio-digest-email";
import type { HoldingShortExposure } from "~/app/portfolio/components/portfolio-short-brief";

describe("renderPortfolioDigestEmail", () => {
  const sampleHoldings: HoldingShortExposure[] = [
    {
      symbol: "PLS",
      shares: 2500,
      marketValue: 9700,
      shortPct: 16.9,
      change30dPp: 1.45,
      asOfDate: "2026-12-12",
    },
    {
      symbol: "BHP",
      shares: 300,
      marketValue: 13200,
      shortPct: 0.85,
      change30dPp: -0.35,
      asOfDate: "2026-12-12",
    },
    {
      symbol: "NEW",
      shares: 1000,
      marketValue: 1500,
      shortPct: null,
      change30dPp: null,
      asOfDate: null,
    },
  ];

  it("renders Melbourne Terminal HTML and plain text with working unsubscribe and truthful missing data", () => {
    const rendered = renderPortfolioDigestEmail(sampleHoldings, {
      recipientName: "Alex",
      siteUrl: "https://shorted.com.au",
      unsubscribeUrl: "https://shorted.com.au/alerts?tab=digest",
    });

    expect(rendered.subject).toContain("PLS +1.4pp");
    expect(rendered.html).toContain("Hi Alex");
    expect(rendered.html).toContain("https://shorted.com.au/shorts/PLS");
    expect(rendered.html).toContain("Rising Short Pressure Watch");
    expect(rendered.html).toContain("Unavailable");
    expect(rendered.html).toContain("Unsubscribe");
    expect(rendered.text).toContain("Unsubscribe: https://shorted.com.au/alerts?tab=digest");
    expect(rendered.text).toContain("- NEW (1,000 sh): Unavailable");
    expect(rendered.byteLength).toBeLessThan(100_000);
    expect(rendered.checks.every((c) => c.ok)).toBe(true);
  });

  it("renders calm green notice when no holdings have rising short pressure", () => {
    const calm = renderPortfolioDigestEmail([
      {
        symbol: "CBA",
        shares: 100,
        marketValue: 14000,
        shortPct: 0.4,
        change30dPp: -0.1,
        asOfDate: "2026-12-12",
      },
    ]);

    expect(calm.html).toContain("Quiet week on shorts");
    expect(calm.subject).toContain("0.40% weighted exposure");
    expect(calm.checks.every((c) => c.ok)).toBe(true);
  });
});
