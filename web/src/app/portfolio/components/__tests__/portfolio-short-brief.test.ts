import {
  buildPortfolioAiBriefPrompt,
  buildPortfolioRiskMarkdown,
  summarizePortfolioShortExposure,
  type HoldingShortExposure,
} from "../portfolio-short-brief";

describe("portfolio-short-brief", () => {
  const sample: HoldingShortExposure[] = [
    {
      symbol: "PLS",
      shares: 1000,
      marketValue: 4000,
      shortPct: 14.0,
      change30dPp: 1.8,
      asOfDate: "2026-12-10",
    },
    {
      symbol: "BHP",
      shares: 100,
      marketValue: 4000,
      shortPct: 2.0,
      change30dPp: -0.3,
      asOfDate: "2026-12-11",
    },
    {
      symbol: "NEW",
      shares: 500,
      marketValue: 2000,
      shortPct: null, // missing data must not be coerced to 0
      change30dPp: null,
      asOfDate: null,
    },
  ];

  it("computes value-weighted short exposure excluding missing holdings (missing != 0)", () => {
    const summary = summarizePortfolioShortExposure(sample);
    // Only PLS ($4k @ 14%) and BHP ($4k @ 2%) contribute => average 8.0%, NOT 6.4%
    expect(summary.weightedShortPct).toBeCloseTo(8.0, 6);
    expect(summary.coveredCount).toBe(2);
    expect(summary.totalCount).toBe(3);
    expect(summary.mostShorted?.symbol).toBe("PLS");
    expect(summary.risingShortHoldings.map((h) => h.symbol)).toEqual(["PLS"]);
    expect(summary.latestAsOfDate).toBe("2026-12-11");
  });

  it("returns null weightedShortPct when no holdings have short coverage", () => {
    const summary = summarizePortfolioShortExposure([sample[2]!]);
    expect(summary.weightedShortPct).toBeNull();
    expect(summary.coveredCount).toBe(0);
    expect(summary.mostShorted).toBeNull();
  });

  it("formats AI brief prompt and Markdown dossier preserving missing values", () => {
    const summary = summarizePortfolioShortExposure(sample);
    const prompt = buildPortfolioAiBriefPrompt(sample, summary);
    expect(prompt).toContain("PLS: 14.00% short (+1.80pp 30d)");
    expect(prompt).toContain("NEW: short data unavailable");
    expect(prompt).toContain("8.00%");

    const md = buildPortfolioRiskMarkdown(sample, summary);
    expect(md).toContain("Value-Weighted Short Exposure:** 8.00%");
    expect(md).toContain("| NEW | 500 | Unavailable | Unavailable |");
  });
});
