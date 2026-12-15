import { downsamplePoints, observedRuns } from "@paprika/chart-kit";
import {
  applyOverlayTransform,
  transformPoints,
  zScore,
} from "@paprika/chart-kit/math";
import { seriesPath } from "@paprika/chart-kit/series";
import { sparklineLayout } from "@paprika/chart-kit/sparkline";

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

  it("renders D3-backed series paths and sparkline layouts cleanly", () => {
    const path = seriesPath(
      [
        { x: 0, y: 10 },
        { x: 20, y: 30 },
        { x: 40, y: 15 },
      ],
      "monotone",
    );
    expect(path.startsWith("M0,10")).toBe(true);

    const layout = sparklineLayout([
      { timestamp: 1000, value: 5.0 },
      { timestamp: 2000, value: 6.2 },
      { timestamp: 3000, value: 5.8 },
    ]);
    expect(layout.path).toBeTruthy();
    expect(layout.fill).toBeTruthy();
    expect(layout.latestValid?.value).toBe(5.8);
  });
});
