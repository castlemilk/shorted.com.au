import { buildPulseDigest } from "../digest";

describe("buildPulseDigest", () => {
  it("builds a clean weekly short-squeeze digest and excludes corporate-action tickers", () => {
    const digest = buildPulseDigest({
      asOfIso: "2026-12-08T00:00:00Z",
      gainers: [
        { productCode: "PLS", name: "Pilbara Minerals", latestShortPosition: 16.4, change: 1.2 },
        { productCode: "ZIPDC", name: "Zip Deferred", latestShortPosition: 8.5, change: 8.5 },
      ],
      losers: [
        { productCode: "BOE", name: "Boss Energy", latestShortPosition: 11.9, change: -1.4 },
      ],
      battlegrounds: [
        {
          code: "LTR",
          name: "Liontown",
          shortPct: 11.2,
          shortPctChange4w: 0.7,
          daysToCover: 6.8,
          squeezeScore: 81,
        },
      ],
      sectors: [
        { name: "Materials", avgShortPercent: 3.1, stockCount: 120 },
        { name: "Consumer Discretionary", avgShortPercent: 4.2, stockCount: 45 },
      ],
    });

    expect(digest.asOfDate).toBe("2026-12-08");
    expect(digest.topBuilders.map((m) => m.productCode)).toEqual(["PLS"]);
    expect(digest.topSectors[0]?.name).toBe("Consumer Discretionary");
    expect(digest.markdownSummary).toContain("**PLS**");
    expect(digest.markdownSummary).not.toContain("ZIPDC");
    expect(digest.markdownSummary).toContain("https://shorted.com.au/pulse/digest");
  });
});
