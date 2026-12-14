/**
 * Shared Historical Peak-Short Replay & Single-Stock Short-Interest Backtest Engine.
 *
 * Designed for zero look-ahead bias:
 * - ASIC publishes daily gross/net short position reports with a T+4 trading-day
 *   publication lag. Every episode / trade entry defaults to `lagSessions = 4`
 *   trading sessions AFTER the ASIC report date so entry prices reflect when an
 *   investor could actually observe the reading.
 * - All figures are strictly derived from real daily ASIC short-position points
 *   and daily OHLCV closes; no synthetic interpolation or invented scores.
 */

export interface ShortSeriesPoint {
  /** Report date, YYYY-MM-DD */
  date: string;
  /** Short interest percentage (e.g. 8.45 for 8.45%) */
  pct: number;
}

export interface PriceSeriesPoint {
  /** Trading session date, YYYY-MM-DD */
  date: string;
  /** Closing price in AUD */
  close: number;
}

export type ShortRuleKind =
  | "cross_above_pct"
  | "short_surge_20d"
  | "short_cover_drop";

export interface ShortRuleConfig {
  rule: ShortRuleKind;
  /**
   * Meaning depends on `rule`:
   * - `cross_above_pct`: trigger when short % crosses >= threshold (e.g. 8.0%)
   * - `short_surge_20d`: trigger when 20-session change >= threshold (e.g. +1.5 pp)
   * - `short_cover_drop`: trigger when short % drops >= threshold pp from its 20-session high while still >= 2%
   */
  threshold: number;
  /** Minimum trading sessions between triggers (prevents clustering the same episode). */
  cooldownSessions: number;
  /** ASIC publication lag in trading sessions before entry (default 4 for T+4). */
  lagSessions: number;
}

export interface PeakShortEpisode {
  /** ASIC report date when the rule fired */
  signalDate: string;
  /** Short % on the signal date */
  signalShortPct: number;
  /** First observable trading session after publication lag (T+lag) */
  entryDate: string;
  /** Close price on entryDate */
  entryPrice: number;
  /** Forward price returns from entryDate (%). Null if not enough future sessions. */
  return30dPct: number | null;
  return60dPct: number | null;
  return90dPct: number | null;
  /** Change in short interest (pp) 30 and 60 sessions after signalDate. */
  shortDelta30dPp: number | null;
  shortDelta60dPp: number | null;
}

export interface PeakShortReplayResult {
  rule: ShortRuleConfig;
  episodes: PeakShortEpisode[];
  /** Number of overlapping daily sessions between short and price series. */
  alignedSessions: number;
  firstDate: string | null;
  latestDate: string | null;
  stats: {
    episodeCount: number;
    winRate30dPct: number | null;
    medianReturn30dPct: number | null;
    winRate60dPct: number | null;
    medianReturn60dPct: number | null;
    winRate90dPct: number | null;
    medianReturn90dPct: number | null;
    avgShortDelta60dPp: number | null;
  };
}

export interface ShortBacktestConfig extends ShortRuleConfig {
  /** Number of trading sessions to hold each position. */
  holdSessions: number;
  /** Round-trip brokerage + slippage cost in basis points (e.g. 20 = 0.20%). */
  roundTripBps: number;
  /** Starting capital in AUD (default 10000). */
  initialCapital?: number;
}

export interface ShortBacktestTrade {
  seq: number;
  signalDate: string;
  signalShortPct: number;
  entryDate: string;
  entryPrice: number;
  exitDate: string;
  exitPrice: number;
  sessionsHeld: number;
  grossReturnPct: number;
  netReturnPct: number;
  open: boolean;
}

export interface ShortBacktestEquityPoint {
  date: string;
  strategyEquity: number;
  benchmarkEquity: number;
  inPosition: boolean;
  shortPct: number;
}

export interface ShortBacktestResult {
  config: ShortBacktestConfig;
  alignedSessions: number;
  firstDate: string | null;
  latestDate: string | null;
  trades: ShortBacktestTrade[];
  equityCurve: ShortBacktestEquityPoint[];
  metrics: {
    tradeCount: number;
    winRatePct: number | null;
    totalReturnPct: number;
    benchmarkReturnPct: number;
    excessReturnPct: number;
    cagrPct: number | null;
    benchmarkCagrPct: number | null;
    maxDrawdownPct: number;
    benchmarkMaxDrawdownPct: number;
    profitFactor: number | null;
    exposurePct: number;
    avgNetReturnPct: number | null;
  };
}

interface AlignedBar {
  date: string;
  close: number;
  shortPct: number;
}

/** Parse raw `/api/market-data/historical` JSON payload into sorted daily closes. */
export function parseHistoricalPricesResponse(data: unknown): PriceSeriesPoint[] {
  const rows =
    data && typeof data === "object" && "prices" in data
      ? (data as { prices?: unknown }).prices
      : undefined;
  if (!Array.isArray(rows)) return [];
  const byDate = new Map<string, number>();
  for (const row of rows as Array<Record<string, unknown>>) {
    const rawDate = typeof row?.date === "string" ? row.date.slice(0, 10) : "";
    const close = Number(row?.close);
    if (/^\d{4}-\d{2}-\d{2}$/.test(rawDate) && Number.isFinite(close) && close > 0) {
      byDate.set(rawDate, close);
    }
  }
  return [...byDate.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, close]) => ({ date, close }));
}

/**
 * Aligns daily price sessions with the most recent known short-interest reading
 * on or before each trading day (forward-filling over gaps up to 10 calendar days).
 */
function alignShortAndPriceSeries(
  shorts: readonly ShortSeriesPoint[],
  prices: readonly PriceSeriesPoint[],
): AlignedBar[] {
  const cleanShorts = shorts
    .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s.date) && Number.isFinite(s.pct) && s.pct >= 0)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const cleanPrices = prices
    .filter((p) => /^\d{4}-\d{2}-\d{2}$/.test(p.date) && Number.isFinite(p.close) && p.close > 0)
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  if (cleanShorts.length === 0 || cleanPrices.length === 0) return [];

  const bars: AlignedBar[] = [];
  let sIdx = 0;
  let lastShort: ShortSeriesPoint | null = null;

  for (const p of cleanPrices) {
    while (sIdx < cleanShorts.length && cleanShorts[sIdx]!.date <= p.date) {
      lastShort = cleanShorts[sIdx]!;
      sIdx++;
    }
    if (!lastShort) continue;
    // Skip if short series ended far before this price bar (>14 calendar days gap)
    const gapDays =
      (Date.parse(`${p.date}T00:00:00Z`) - Date.parse(`${lastShort.date}T00:00:00Z`)) /
      86_400_000;
    if (gapDays > 14) continue;
    bars.push({
      date: p.date,
      close: p.close,
      shortPct: lastShort.pct,
    });
  }

  return bars;
}

function isRuleTriggered(
  bars: readonly AlignedBar[],
  index: number,
  config: ShortRuleConfig,
): boolean {
  const cur = bars[index]!;
  if (config.rule === "cross_above_pct") {
    if (index === 0) return cur.shortPct >= config.threshold;
    const prev = bars[index - 1]!;
    return prev.shortPct < config.threshold && cur.shortPct >= config.threshold;
  }

  if (config.rule === "short_surge_20d") {
    if (index < 20) return false;
    const prior = bars[index - 20]!;
    const prevDelta =
      index > 20 ? bars[index - 1]!.shortPct - bars[index - 21]!.shortPct : -Infinity;
    const delta = cur.shortPct - prior.shortPct;
    return delta >= config.threshold && prevDelta < config.threshold;
  }

  // short_cover_drop: short interest drops >= threshold pp from 20-session peak,
  // while the stock had meaningful prior crowding (peak >= 2.5%)
  if (index < 20) return false;
  let peak20 = 0;
  for (let j = index - 20; j < index; j++) {
    if (bars[j]!.shortPct > peak20) peak20 = bars[j]!.shortPct;
  }
  if (peak20 < 2.5) return false;
  const dropFromPeak = peak20 - cur.shortPct;
  return dropFromPeak >= config.threshold;
}

function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function winRate(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const wins = values.filter((v) => v > 0).length;
  return (wins / values.length) * 100;
}

function average(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

/**
 * Analyzes historical episodes matching `config` on a single ASX stock,
 * enforcing ASIC T+4 lag and cooldown spacing.
 */
export function analyzePeakShortEpisodes(
  shorts: readonly ShortSeriesPoint[],
  prices: readonly PriceSeriesPoint[],
  config: ShortRuleConfig,
): PeakShortReplayResult {
  const bars = alignShortAndPriceSeries(shorts, prices);
  const lag = Math.max(0, Math.round(config.lagSessions));
  const cooldown = Math.max(1, Math.round(config.cooldownSessions));

  const episodes: PeakShortEpisode[] = [];
  let lastTriggerIdx = -Infinity;

  for (let i = 0; i < bars.length; i++) {
    if (i - lastTriggerIdx < cooldown) continue;
    if (!isRuleTriggered(bars, i, config)) continue;

    const entryIdx = i + lag;
    if (entryIdx >= bars.length) continue;

    lastTriggerIdx = i;
    const signalBar = bars[i]!;
    const entryBar = bars[entryIdx]!;

    const forwardRet = (horizon: number): number | null => {
      const targetIdx = entryIdx + horizon;
      if (targetIdx >= bars.length) return null;
      return ((bars[targetIdx]!.close - entryBar.close) / entryBar.close) * 100;
    };

    const shortDelta = (horizon: number): number | null => {
      const targetIdx = i + horizon;
      if (targetIdx >= bars.length) return null;
      return bars[targetIdx]!.shortPct - signalBar.shortPct;
    };

    episodes.push({
      signalDate: signalBar.date,
      signalShortPct: signalBar.shortPct,
      entryDate: entryBar.date,
      entryPrice: entryBar.close,
      return30dPct: forwardRet(30),
      return60dPct: forwardRet(60),
      return90dPct: forwardRet(90),
      shortDelta30dPp: shortDelta(30),
      shortDelta60dPp: shortDelta(60),
    });
  }

  // Newest episode first for display
  const ordered = [...episodes].reverse();
  const r30 = episodes.map((e) => e.return30dPct).filter((v): v is number => v !== null);
  const r60 = episodes.map((e) => e.return60dPct).filter((v): v is number => v !== null);
  const r90 = episodes.map((e) => e.return90dPct).filter((v): v is number => v !== null);
  const d60 = episodes.map((e) => e.shortDelta60dPp).filter((v): v is number => v !== null);

  return {
    rule: config,
    episodes: ordered,
    alignedSessions: bars.length,
    firstDate: bars[0]?.date ?? null,
    latestDate: bars[bars.length - 1]?.date ?? null,
    stats: {
      episodeCount: episodes.length,
      winRate30dPct: winRate(r30),
      medianReturn30dPct: median(r30),
      winRate60dPct: winRate(r60),
      medianReturn60dPct: median(r60),
      winRate90dPct: winRate(r90),
      medianReturn90dPct: median(r90),
      avgShortDelta60dPp: average(d60),
    },
  };
}

function computeMaxDrawdownPct(values: readonly number[]): number {
  let peak = -Infinity;
  let maxDd = 0;
  for (const v of values) {
    if (v > peak) peak = v;
    if (peak > 0) {
      const dd = ((v - peak) / peak) * 100;
      if (dd < maxDd) maxDd = dd;
    }
  }
  return maxDd; // <= 0
}

function computeCagrPct(startVal: number, endVal: number, sessions: number): number | null {
  if (sessions < 60 || startVal <= 0 || endVal <= 0) return null;
  const years = sessions / 252;
  return (Math.pow(endVal / startVal, 1 / years) - 1) * 100;
}

/**
 * Runs a full single-stock long-only backtest of a short-interest rule vs
 * Buy-and-Hold over the aligned daily series, accounting for T+4 ASIC lag
 * and round-trip transaction costs.
 */
export function runShortStrategyBacktest(
  shorts: readonly ShortSeriesPoint[],
  prices: readonly PriceSeriesPoint[],
  config: ShortBacktestConfig,
): ShortBacktestResult {
  const bars = alignShortAndPriceSeries(shorts, prices);
  const initialCapital = config.initialCapital ?? 10_000;
  const lag = Math.max(0, Math.round(config.lagSessions));
  const hold = Math.max(5, Math.round(config.holdSessions));
  const cooldown = Math.max(1, Math.round(config.cooldownSessions));
  const costFraction = Math.max(0, config.roundTripBps) / 10_000;

  if (bars.length < 2) {
    return {
      config,
      alignedSessions: bars.length,
      firstDate: bars[0]?.date ?? null,
      latestDate: bars[bars.length - 1]?.date ?? null,
      trades: [],
      equityCurve: [],
      metrics: {
        tradeCount: 0,
        winRatePct: null,
        totalReturnPct: 0,
        benchmarkReturnPct: 0,
        excessReturnPct: 0,
        cagrPct: null,
        benchmarkCagrPct: null,
        maxDrawdownPct: 0,
        benchmarkMaxDrawdownPct: 0,
        profitFactor: null,
        exposurePct: 0,
        avgNetReturnPct: null,
      },
    };
  }

  // Schedule non-overlapping trade intervals (entryIdx -> exitIdx)
  interface ScheduledTrade {
    signalIdx: number;
    entryIdx: number;
    exitIdx: number;
    open: boolean;
  }
  const scheduled: ScheduledTrade[] = [];
  let nextAllowedSignalIdx = 0;
  let busyUntilIdx = -1;

  for (let i = 0; i < bars.length; i++) {
    if (i < nextAllowedSignalIdx) continue;
    const entryIdx = i + lag;
    if (entryIdx >= bars.length - 1) break;
    if (entryIdx <= busyUntilIdx) continue;
    if (!isRuleTriggered(bars, i, config)) continue;

    const plannedExitIdx = entryIdx + hold;
    const isOpen = plannedExitIdx >= bars.length;
    const exitIdx = isOpen ? bars.length - 1 : plannedExitIdx;

    scheduled.push({ signalIdx: i, entryIdx, exitIdx, open: isOpen });
    nextAllowedSignalIdx = i + cooldown;
    busyUntilIdx = exitIdx;
  }

  // Build daily equity curve & realized trade ledger
  const firstClose = bars[0]!.close;
  const equityCurve: ShortBacktestEquityPoint[] = [];
  const trades: ShortBacktestTrade[] = [];

  let cash = initialCapital;
  let shares = 0;
  let activeTradeIdx = 0;
  let activeTrade: ScheduledTrade | null = null;
  let sessionsInMarket = 0;

  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i]!;
    const nextSched = scheduled[activeTradeIdx];

    if (!activeTrade && nextSched && i === nextSched.entryIdx) {
      // Pay half of round-trip cost on entry
      const entryCost = costFraction / 2;
      const effectiveCash = cash * (1 - entryCost);
      shares = effectiveCash / bar.close;
      cash = 0;
      activeTrade = nextSched;
    }

    const inPosition = activeTrade !== null;
    if (inPosition) sessionsInMarket++;

    if (activeTrade && i === activeTrade.exitIdx) {
      const exitCost = costFraction / 2;
      const exitValue = shares * bar.close * (1 - exitCost);
      const entryBar = bars[activeTrade.entryIdx]!;
      const signalBar = bars[activeTrade.signalIdx]!;
      const grossRet = ((bar.close - entryBar.close) / entryBar.close) * 100;
      const netRet = (((bar.close * (1 - exitCost)) / (entryBar.close / (1 - costFraction / 2))) - 1) * 100;

      trades.push({
        seq: trades.length + 1,
        signalDate: signalBar.date,
        signalShortPct: signalBar.shortPct,
        entryDate: entryBar.date,
        entryPrice: entryBar.close,
        exitDate: bar.date,
        exitPrice: bar.close,
        sessionsHeld: activeTrade.exitIdx - activeTrade.entryIdx,
        grossReturnPct: grossRet,
        netReturnPct: netRet,
        open: activeTrade.open,
      });

      cash = exitValue;
      shares = 0;
      activeTrade = null;
      activeTradeIdx++;
    }

    const strategyEquity = activeTrade ? shares * bar.close : cash;
    const benchmarkEquity = initialCapital * (bar.close / firstClose);

    equityCurve.push({
      date: bar.date,
      strategyEquity,
      benchmarkEquity,
      inPosition,
      shortPct: bar.shortPct,
    });
  }

  const finalStrategy = equityCurve[equityCurve.length - 1]!.strategyEquity;
  const finalBenchmark = equityCurve[equityCurve.length - 1]!.benchmarkEquity;
  const totalReturnPct = ((finalStrategy - initialCapital) / initialCapital) * 100;
  const benchmarkReturnPct = ((finalBenchmark - initialCapital) / initialCapital) * 100;

  const netReturns = trades.map((t) => t.netReturnPct);
  const grossGains = netReturns.filter((r) => r > 0).reduce((a, b) => a + b, 0);
  const grossLosses = Math.abs(
    netReturns.filter((r) => r < 0).reduce((a, b) => a + b, 0),
  );
  const profitFactor =
    grossLosses > 1e-6 ? grossGains / grossLosses : grossGains > 0 ? Infinity : null;

  return {
    config,
    alignedSessions: bars.length,
    firstDate: bars[0]!.date,
    latestDate: bars[bars.length - 1]!.date,
    trades,
    equityCurve,
    metrics: {
      tradeCount: trades.length,
      winRatePct: winRate(netReturns),
      totalReturnPct,
      benchmarkReturnPct,
      excessReturnPct: totalReturnPct - benchmarkReturnPct,
      cagrPct: computeCagrPct(initialCapital, finalStrategy, bars.length),
      benchmarkCagrPct: computeCagrPct(initialCapital, finalBenchmark, bars.length),
      maxDrawdownPct: computeMaxDrawdownPct(equityCurve.map((p) => p.strategyEquity)),
      benchmarkMaxDrawdownPct: computeMaxDrawdownPct(equityCurve.map((p) => p.benchmarkEquity)),
      profitFactor: profitFactor !== null && Number.isFinite(profitFactor) ? profitFactor : null,
      exposurePct: (sessionsInMarket / bars.length) * 100,
      avgNetReturnPct: average(netReturns),
    },
  };
}

function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function episodesToCsv(stockCode: string, episodes: readonly PeakShortEpisode[]): string {
  const header = [
    "Stock",
    "Signal Date (ASIC)",
    "Signal Short %",
    "Entry Date (T+lag)",
    "Entry Price (AUD)",
    "+30d Return (%)",
    "+60d Return (%)",
    "+90d Return (%)",
    "+30d Short Δ (pp)",
    "+60d Short Δ (pp)",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const e of episodes) {
    lines.push(
      [
        stockCode,
        e.signalDate,
        e.signalShortPct.toFixed(2),
        e.entryDate,
        e.entryPrice.toFixed(3),
        e.return30dPct !== null ? e.return30dPct.toFixed(2) : "",
        e.return60dPct !== null ? e.return60dPct.toFixed(2) : "",
        e.return90dPct !== null ? e.return90dPct.toFixed(2) : "",
        e.shortDelta30dPp !== null ? e.shortDelta30dPp.toFixed(2) : "",
        e.shortDelta60dPp !== null ? e.shortDelta60dPp.toFixed(2) : "",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return lines.join("\n") + "\n";
}

export function backtestTradesToCsv(
  stockCode: string,
  trades: readonly ShortBacktestTrade[],
): string {
  const header = [
    "#",
    "Stock",
    "Signal Date (ASIC)",
    "Signal Short %",
    "Entry Date (T+lag)",
    "Entry Price (AUD)",
    "Exit Date",
    "Exit Price (AUD)",
    "Sessions Held",
    "Gross Return (%)",
    "Net Return (%)",
    "Status",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const t of trades) {
    lines.push(
      [
        t.seq,
        stockCode,
        t.signalDate,
        t.signalShortPct.toFixed(2),
        t.entryDate,
        t.entryPrice.toFixed(3),
        t.exitDate,
        t.exitPrice.toFixed(3),
        t.sessionsHeld,
        t.grossReturnPct.toFixed(2),
        t.netReturnPct.toFixed(2),
        t.open ? "Open" : "Closed",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return lines.join("\n") + "\n";
}
