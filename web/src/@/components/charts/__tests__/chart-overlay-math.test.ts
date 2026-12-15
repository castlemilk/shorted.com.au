import {
  applyOverlayTransform,
  drawdown,
  normalizedIndex,
  percentileRank,
  rateOfChange,
  rollingCorrelation,
  seriesRatio,
  seriesSpread,
  zScore,
} from "../chart-overlay-math";

describe("chart-overlay-math", () => {
  it("computes rolling z-score and preserves missing observations as null", () => {
    const series = [10, 10, 12, 14, null, 16, 18, 20];
    const z = zScore(series, 3);
    expect(z[0]).toBeNull();
    expect(z[1]).toBeNull();
    expect(z[2]).toBeCloseTo(1.4142, 3);
    expect(z[4]).toBeNull();
    // Window including index 4 (null) stays null
    expect(z[5]).toBeNull();
    expect(z[6]).toBeNull();
    // Window [16, 18, 20] is complete again
    expect(z[7]).toBeCloseTo(1.2247, 3);
  });

  it("computes diff and percentage rate of change without coercing nulls", () => {
    expect(rateOfChange([10, 12, 15, null, 18], 2, "diff")).toEqual([
      null,
      null,
      5,
      null,
      3,
    ]);
    const pct = rateOfChange([10, 15, 20], 1, "pct");
    expect(pct[0]).toBeNull();
    expect(pct[1]).toBeCloseTo(50, 5);
    expect(pct[2]).toBeCloseTo(33.3333, 3);
  });

  it("computes peak-to-trough drawdown <= 0 while ignoring nulls", () => {
    const dd = drawdown([100, 120, 90, null, 108, 125]);
    expect(dd[0]).toBe(0);
    expect(dd[1]).toBe(0);
    expect(dd[2]).toBeCloseTo(-25, 5);
    expect(dd[3]).toBeNull();
    expect(dd[4]).toBeCloseTo(-10, 5);
    expect(dd[5]).toBe(0);
  });

  it("computes rolling Pearson correlation accurately", () => {
    const a = [1, 2, 3, 4, 5];
    const b = [10, 8, 6, 4, 2];
    const corr = rollingCorrelation(a, b, 3);
    expect(corr[0]).toBeNull();
    expect(corr[1]).toBeNull();
    expect(corr[2]).toBeCloseTo(-1, 6);
    expect(corr[4]).toBeCloseTo(-1, 6);
  });

  it("computes rebased index, percentile rank, spread, and ratio safely", () => {
    expect(normalizedIndex([null, 0, 50, 75, 100])).toEqual([
      null,
      null,
      100,
      150,
      200,
    ]);
    expect(percentileRank([1, 2, 3, 4, 5], 4)[4]).toBe(100);
    expect(seriesSpread([10, null, 5], [4, 2, 3])).toEqual([6, null, 2]);
    expect(seriesRatio([10, 8, 6], [2, 0, null])).toEqual([5, null, null]);
  });

  it("runs declarative overlay transforms including Bollinger bands with gaps", () => {
    const res = applyOverlayTransform([10, 11, 12, 13, 14, 15], {
      fn: "bollinger",
      window: 3,
      k: 2,
    });
    expect(res.bands).toBeDefined();
    expect(res.line[2]).toBeCloseTo(11, 5);
    expect(res.bands!.upper[2]!).toBeGreaterThan(11);
    expect(res.bands!.lower[2]!).toBeLessThan(11);
  });
});
