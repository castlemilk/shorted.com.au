import { downsamplePoints, observedRuns } from "@paprika/chart-kit";
import { createSeriesCache } from "@paprika/chart-kit/cache";
import {
  applyOverlayTransform,
  transformPoints,
  zScore,
} from "@paprika/chart-kit/math";
import {
  alignSeries,
  formatMetricValue,
  niceDomain,
  summarizeSeries,
} from "@paprika/chart-kit/metrics";
import { pieLayout } from "@paprika/chart-kit/pie";
import { areaPath, seriesPath } from "@paprika/chart-kit/series";
import { sparklineLayout } from "@paprika/chart-kit/sparkline";
import { STYLE_LOOKS } from "@paprika/chart-kit/studio";

describe("@paprika/chart-kit integration", () => {
  it("runs core sampling and observedRuns cleanly", () => {
    const points = [
      { timestamp: 1000, value: 4.2 },
      { timestamp: 2000, value: null },
      { timestamp: 3000, value: 5.1 },
      { timestamp: 4000, value: 5.8 },
    ];
    expect(downsamplePoints(points, 10)).toHaveLength(4);
    const runs = observedRuns(points);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toHaveLength(1);
    expect(runs[1]).toHaveLength(2);
  });

  it("runs math transforms and Point[] adapter cleanly", () => {
    const zs = zScore([10, 10, 10, 14], 4);
    expect(zs[3]).toBeCloseTo(Math.sqrt(3), 5);

    const out = applyOverlayTransform([100, 120, 90], { fn: "drawdown" });
    expect(out.unitSuffix).toBe("%");
    expect(out.line[2]).toBeCloseTo(-25, 5);

    const ptOut = transformPoints(
      [
        { timestamp: 1, value: 100 },
        { timestamp: 2, value: 120 },
        { timestamp: 3, value: 90 },
      ],
      { fn: "drawdown" },
    );
    expect(ptOut.line[2]?.value).toBeCloseTo(-25, 5);
  });

  it("runs metrics summaries, as-of alignment, niceDomain and SWR series cache", async () => {
    const summary = summarizeSeries([10, null, 15, 20]);
    expect(summary.observedCount).toBe(3);
    expect(summary.missingCount).toBe(1);
    expect(summary.deltaAbs).toBe(5);
    expect(formatMetricValue(summary.coverageRatio * 100, "percent", { decimals: 0 })).toBe("75%");

    const aligned = alignSeries(
      [
        { timestamp: 1000, value: 3.1 },
        { timestamp: 2000, value: 3.4 },
      ],
      [{ timestamp: 1000, value: 16.2 }],
      { maxGapMs: 1500 },
    );
    expect(aligned[1]?.secondary).toBe(16.2);

    const domain = niceDomain([16.4, 20.5]);
    expect(domain.ticks.length).toBeGreaterThanOrEqual(3);

    const cache = createSeriesCache<number>({ ttlMs: 10_000 });
    expect(await cache.getOrFetch("k", async () => 7)).toBe(7);
    expect(cache.peek("k")).toBe(7);
  });

  it("renders D3-backed series paths, area washes, sparklines, pies and studio looks", () => {
    const pts = [
      { x: 0, y: 10 },
      { x: 20, y: 30 },
      { x: 40, y: 15 },
    ];
    expect(seriesPath(pts, "monotone").startsWith("M0,10")).toBe(true);
    expect(areaPath(pts, 100, "monotone")).toContain("100");

    const layout = sparklineLayout([
      { timestamp: 1000, value: 5.0 },
      { timestamp: 2000, value: 6.2 },
      { timestamp: 3000, value: 5.8 },
    ]);
    expect(layout.path).toBeTruthy();
    expect(layout.fill).toBeTruthy();
    expect(layout.latestValid?.value).toBe(5.8);

    const donut = pieLayout(
      [
        { name: "Lithium", v: 18 },
        { name: "Uranium", v: 12 },
      ],
      (d) => d.v,
      60,
      34,
    );
    expect(donut.slices).toHaveLength(2);
    expect(STYLE_LOOKS.length).toBeGreaterThanOrEqual(5);
  });
});
