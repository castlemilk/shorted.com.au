import {
  buildDislocationRows,
  classifyDislocationQuadrant,
  summarizeSectorDislocations,
  type DislocationInputStock,
} from "../dislocation";

const sample = (overrides: Partial<DislocationInputStock>): DislocationInputStock => ({
  stockCode: "PLS",
  companyName: "Pilbara Minerals",
  industry: "Materials",
  shortPct: 14.2,
  shortPctChange4w: 0.9,
  latestPrice: 3.1,
  priceChange1m: 12.5,
  daysToCover: 7.4,
  squeezeScore: 84,
  divergenceScore: 76,
  marketCap: 9_000_000_000,
  ...overrides,
});

describe("dislocation", () => {
  it("classifies the 4 short-market dislocation quadrants accurately", () => {
    expect(
      classifyDislocationQuadrant({ shortPct: 12, shortPctChange4w: 0.4, priceChange1m: 8 }),
    ).toBe("squeeze-ignition");
    expect(
      classifyDislocationQuadrant({ shortPct: 9, shortPctChange4w: 1.0, priceChange1m: -12 }),
    ).toBe("crowded-capitulation");
    expect(
      classifyDislocationQuadrant({ shortPct: 4, shortPctChange4w: -1.2, priceChange1m: 4 }),
    ).toBe("cover-rally");
    expect(
      classifyDislocationQuadrant({ shortPct: 3.5, shortPctChange4w: 1.1, priceChange1m: 1.5 }),
    ).toBe("stealth-build");
    expect(
      classifyDislocationQuadrant({ shortPct: 3, shortPctChange4w: 0.1, priceChange1m: 0.5 }),
    ).toBe("neutral");
  });

  it("deduplicates by stockCode, ranks by dislocationScore, and summarizes sectors", () => {
    const rows = buildDislocationRows([
      sample({ stockCode: "PLS", squeezeScore: 85, industry: "Materials" }),
      sample({ stockCode: "pls", squeezeScore: 70, industry: "Materials" }),
      sample({
        stockCode: "JBH",
        companyName: "JB Hi-Fi",
        industry: "Consumer Discretionary",
        shortPct: 7.5,
        priceChange1m: -9.0,
        daysToCover: 4.0,
        squeezeScore: 55,
      }),
    ]);

    expect(rows).toHaveLength(2);
    expect(rows[0]?.stockCode).toBe("PLS");
    expect(rows[0]?.quadrant).toBe("squeeze-ignition");
    expect(rows[1]?.quadrant).toBe("crowded-capitulation");

    const sectors = summarizeSectorDislocations(rows);
    expect(sectors[0]?.industry).toBe("Materials");
    expect(sectors[0]?.squeezeIgnitionCount).toBe(1);
    expect(sectors[1]?.industry).toBe("Consumer Discretionary");
  });
});
