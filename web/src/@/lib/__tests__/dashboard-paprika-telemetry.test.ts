import { resolveDashboardSeriesColor } from "~/@/components/dashboard/dashboard-chart-look-context";
import {
  clearAllDashboardCaches,
  getDashboardCacheSummary,
} from "~/@/lib/dashboard-cache-telemetry";
import { computeWidgetSignalSummary } from "~/@/lib/widget-signal-summary";

describe("dashboard Paprika look, signal summary, and cache telemetry", () => {
  it("preserves native fallback colors in shorted mode and maps Paprika palettes otherwise", () => {
    expect(resolveDashboardSeriesColor("shorted", 0, "#ef4444")).toBe("#ef4444");
    const editorial = resolveDashboardSeriesColor("editorial", 0, "#ef4444");
    const ocean = resolveDashboardSeriesColor("ocean-glow", 0, "#ef4444");
    expect(editorial).toMatch(/^#[0-9a-f]{6}$/i);
    expect(ocean).toMatch(/^#[0-9a-f]{6}$/i);
    expect(editorial).not.toBe(ocean);
  });

  it("computes truthful coverage, period delta, and client-side Price↔Short correlation", () => {
    const day = 86_400_000;
    const base = 1_700_000_000_000;
    const shortPts = [10, 11, 12, 13, 14, 15].map((value, i) => ({
      timestamp: base + i * day,
      value,
    }));
    const pricePts = [4.0, 3.8, 3.6, 3.4, 3.2, 3.0].map((value, i) => ({
      timestamp: base + i * day,
      value,
    }));

    const summary = computeWidgetSignalSummary(shortPts, pricePts, 6);
    expect(summary.shortSummary.latest).toBe(15);
    expect(summary.formatted.latestShort).toBe("15.00%");
    expect(summary.formatted.shortPeriodDelta).toBe("+5.00pp");
    expect(summary.formatted.coverage).toBe("100%");
    expect(summary.priceShortCorrelation).toBeCloseTo(-1, 5);
    expect(summary.formatted.correlation).toBe("-1.00r");
  });

  it("keeps empty/missing series truthful with em-dash formatting", () => {
    const empty = computeWidgetSignalSummary([
      { timestamp: 1000, value: null },
      { timestamp: 2000, value: null },
    ]);
    expect(empty.shortSummary.latest).toBeNull();
    expect(empty.formatted.latestShort).toBe("—");
    expect(empty.formatted.coverage).toBe("—");
    expect(empty.formatted.correlation).toBe("—");
  });

  it("aggregates and clears dashboard caches cleanly", () => {
    clearAllDashboardCaches();
    const stats = getDashboardCacheSummary();
    expect(stats.entries).toBe(0);
    expect(stats.buckets.length).toBeGreaterThanOrEqual(5);
  });
});
