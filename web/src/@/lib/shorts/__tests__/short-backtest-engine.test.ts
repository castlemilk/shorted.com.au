import {
  analyzePeakShortEpisodes,
  backtestTradesToCsv,
  episodesToCsv,
  parseHistoricalPricesResponse,
  runShortStrategyBacktest,
  type PriceSeriesPoint,
  type ShortSeriesPoint,
} from "../short-backtest-engine";

function makeSyntheticSeries(days: number): {
  shorts: ShortSeriesPoint[];
  prices: PriceSeriesPoint[];
} {
  const shorts: ShortSeriesPoint[] = [];
  const prices: PriceSeriesPoint[] = [];
  const start = Date.UTC(2023, 0, 2);

  for (let i = 0; i < days; i++) {
    const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    // Create two distinct short spikes around day 20 and day 140
    let pct = 3.0;
    if (i >= 20 && i < 45) pct = 9.0 - (i - 20) * 0.2;
    if (i >= 140 && i < 165) pct = 9.5 - (i - 140) * 0.2;

    // Price rallies after each short spike (+20% over 60 sessions)
    let close = 10.0;
    if (i >= 24 && i <= 84) close = 10.0 + ((i - 24) / 60) * 2.0;
    else if (i > 84 && i < 144) close = 12.0;
    else if (i >= 144 && i <= 204) close = 12.0 + ((i - 144) / 60) * 2.4;
    else if (i > 204) close = 14.4;

    shorts.push({ date, pct });
    prices.push({ date, close });
  }
  return { shorts, prices };
}

describe("short-backtest-engine", () => {
  it("parses historical prices response and drops zero/invalid closes", () => {
    const parsed = parseHistoricalPricesResponse({
      prices: [
        { date: "2025-01-03T00:00:00Z", close: 12.5 },
        { date: "2025-01-02T00:00:00Z", close: 11.0 },
        { date: "2025-01-04T00:00:00Z", close: 0 },
      ],
    });
    expect(parsed).toEqual([
      { date: "2025-01-02", close: 11.0 },
      { date: "2025-01-03", close: 12.5 },
    ]);
  });

  it("detects non-overlapping episodes with T+4 ASIC lag and computes forward returns", () => {
    const { shorts, prices } = makeSyntheticSeries(260);
    const replay = analyzePeakShortEpisodes(shorts, prices, {
      rule: "cross_above_pct",
      threshold: 8.0,
      cooldownSessions: 30,
      lagSessions: 4,
    });

    expect(replay.stats.episodeCount).toBe(2);
    expect(replay.stats.winRate60dPct).toBe(100);
    expect(replay.stats.medianReturn60dPct).toBeCloseTo(20.0, 1);

    // Entry date must be 4 sessions AFTER signal date (zero look-ahead)
    const oldest = replay.episodes[replay.episodes.length - 1]!;
    expect(oldest.signalDate).toBe(shorts[20]!.date);
    expect(oldest.entryDate).toBe(shorts[24]!.date);
    expect(oldest.return60dPct).toBeCloseTo(20.0, 1);
  });

  it("runs a single-stock backtest with costs, equity curve, and drawdown metrics", () => {
    const { shorts, prices } = makeSyntheticSeries(260);
    const result = runShortStrategyBacktest(shorts, prices, {
      rule: "cross_above_pct",
      threshold: 8.0,
      cooldownSessions: 30,
      lagSessions: 4,
      holdSessions: 60,
      roundTripBps: 20,
      initialCapital: 10_000,
    });

    expect(result.metrics.tradeCount).toBe(2);
    expect(result.metrics.winRatePct).toBe(100);
    // Two +20% trades minus 0.20% round-trip costs each -> ~+43.4% total return
    expect(result.metrics.totalReturnPct).toBeGreaterThan(42);
    expect(result.metrics.totalReturnPct).toBeLessThan(44.5);
    expect(result.metrics.exposurePct).toBeGreaterThan(40);
    expect(result.equityCurve.length).toBe(260);
  });

  it("supports short_surge_20d and short_cover_drop rules", () => {
    const { shorts, prices } = makeSyntheticSeries(260);
    const surge = analyzePeakShortEpisodes(shorts, prices, {
      rule: "short_surge_20d",
      threshold: 3.0,
      cooldownSessions: 30,
      lagSessions: 4,
    });
    expect(surge.stats.episodeCount).toBe(2);

    const cover = analyzePeakShortEpisodes(shorts, prices, {
      rule: "short_cover_drop",
      threshold: 2.0,
      cooldownSessions: 30,
      lagSessions: 4,
    });
    expect(cover.stats.episodeCount).toBeGreaterThanOrEqual(1);
  });

  it("exports episode and trade CSVs cleanly", () => {
    const { shorts, prices } = makeSyntheticSeries(260);
    const replay = analyzePeakShortEpisodes(shorts, prices, {
      rule: "cross_above_pct",
      threshold: 8.0,
      cooldownSessions: 30,
      lagSessions: 4,
    });
    const epCsv = episodesToCsv("PLS", replay.episodes);
    expect(epCsv).toContain('"Signal Date (ASIC)"');
    expect(epCsv).toContain('"PLS"');

    const bt = runShortStrategyBacktest(shorts, prices, {
      rule: "cross_above_pct",
      threshold: 8.0,
      cooldownSessions: 30,
      lagSessions: 4,
      holdSessions: 60,
      roundTripBps: 20,
    });
    const trCsv = backtestTradesToCsv("PLS", bt.trades);
    expect(trCsv).toContain('"Net Return (%)"');
    expect(trCsv).toContain('"Closed"');
  });
});
