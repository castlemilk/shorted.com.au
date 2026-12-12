import {
  analyzePortfolioShortRisk,
  buildPortfolioCsvReport,
  buildPortfolioMarkdownReport,
  decodePortfolioQuery,
  encodePortfolioQuery,
  parseHoldingsText,
  type PortfolioStockReference,
} from "../portfolio-stress";

describe("portfolio-stress", () => {
  const refs = new Map<string, PortfolioStockReference>([
    ["PLS", { code: "PLS", name: "Pilbara Minerals", shortPct: 16.4, daysToCover: 8.2, shortPctChange4w: 1.5 }],
    ["BHP", { code: "BHP", name: "BHP Group", shortPct: 0.9, daysToCover: 1.1, shortPctChange4w: -0.1 }],
    ["LTR", { code: "LTR", name: "Liontown Resources", shortPct: 11.2, daysToCover: 6.4, shortPctChange4w: 0.8 }],
    ["WES", { code: "WES", name: "Wesfarmers", shortPct: 1.4, daysToCover: 2.0, shortPctChange4w: 0.0 }],
  ]);

  it("parses pasted text across whitespace, colon, CSV, and .AX suffix formats", () => {
    const parsed = parseHoldingsText(`
      Ticker, Weight
      PLS.AX, 25%
      bhp:30
      WES $20
      PLS 5
    `);
    expect(parsed).toEqual([
      { code: "PLS", weight: 30 },
      { code: "BHP", weight: 30 },
      { code: "WES", weight: 20 },
    ]);
  });

  it("round-trips shareable URL query encoding cleanly", () => {
    const encoded = encodePortfolioQuery([
      { code: "pls", weight: 33.333 },
      { code: "BHP", weight: 66.666 },
    ]);
    expect(encoded).toBe("PLS:33.33,BHP:66.67");
    expect(decodePortfolioQuery(encoded)).toEqual([
      { code: "PLS", weight: 33.33 },
      { code: "BHP", weight: 66.67 },
    ]);
  });

  it("computes weighted short interest, crowded buckets, DTC, and shock impact", () => {
    const result = analyzePortfolioShortRisk(
      [
        { code: "PLS", weight: 40 },
        { code: "LTR", weight: 20 },
        { code: "BHP", weight: 40 },
      ],
      refs,
      25,
    );

    // 0.4 * 16.4 + 0.2 * 11.2 + 0.4 * 0.9 = 6.56 + 2.24 + 0.36 = 9.16
    expect(result.weightedShortPct).toBeCloseTo(9.16, 2);
    expect(result.crowded5PctWeight).toBeCloseTo(60, 1);
    expect(result.crowded10PctWeight).toBeCloseTo(60, 1);
    expect(result.riskTier).toBe("high");
    // 60% crowded weight * +25% shock = +15.0% portfolio impact
    expect(result.crowdedShockImpactPct).toBeCloseTo(15.0, 2);
    expect(result.weightedDaysToCover).toBeCloseTo(0.4 * 8.2 + 0.2 * 6.4 + 0.4 * 1.1, 2);
    expect(result.matchedCount).toBe(3);
    expect(result.holdings[0]?.code).toBe("PLS");
  });

  it("supports custom short% override for unmatched tickers and exports Markdown/CSV", () => {
    const result = analyzePortfolioShortRisk(
      [
        { code: "BHP", weight: 50 },
        { code: "ZZZ", weight: 50, customShortPct: 7.5, customDaysToCover: 4.0 },
      ],
      refs,
      -10,
    );
    expect(result.matchedCount).toBe(1);
    expect(result.weightedShortPct).toBeCloseTo(4.2, 2);
    expect(result.crowded5PctWeight).toBeCloseTo(50, 1);
    expect(result.crowdedShockImpactPct).toBeCloseTo(-5, 2);

    const md = buildPortfolioMarkdownReport(result, "2026-12-08");
    expect(md).toContain("ASIC as of 2026-12-08");
    expect(md).toContain("| ZZZ |");

    const csv = buildPortfolioCsvReport(result);
    expect(csv).toContain("ticker,name,weight_pct,short_pct");
    expect(csv).toContain("ZZZ,\"ZZZ\",50.00,7.50,4.00,elevated,custom");
  });
});
