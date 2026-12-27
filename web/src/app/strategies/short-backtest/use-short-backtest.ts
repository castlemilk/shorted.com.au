"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "next/navigation";
import {
  backtestTradesToCsv,
  parseHistoricalPricesResponse,
  runShortStrategyBacktest,
  type PriceSeriesPoint,
  type ShortBacktestEquityPoint,
  type ShortRuleKind,
  type ShortSeriesPoint,
} from "~/@/lib/shorts/short-backtest-engine";
import { useCopied } from "~/@/hooks/use-copied";
import { useFeatureGate } from "~/@/hooks/use-feature-gate";

export const QUICK_TICKERS = ["PLS", "BOE", "MIN", "ZIP", "BHP", "WES", "FMG", "LYC"] as const;
const CODE_RE = /^[A-Z0-9]{1,6}$/;
/** Trading days to wait after a sale before the rule may buy again. */
export const WAIT_OPTIONS = [15, 30, 60] as const;
const WAIT = 30;

export const RULE_OPTIONS: ReadonlyArray<{
  id: ShortRuleKind;
  label: string;
  hint: string;
  defaultThreshold: number;
  unit: string;
  min: number;
  max: number;
  step: number;
}> = [
  {
    id: "cross_above_pct",
    label: "Crowded short threshold (cross ≥ %)",
    hint: "Long entry when ASIC short interest crosses above your threshold %.",
    defaultThreshold: 8.0,
    unit: "%",
    min: 1.0,
    max: 25.0,
    step: 0.5,
  },
  {
    id: "short_surge_20d",
    label: "20-day short surge (Δ ≥ pp)",
    hint: "Long contrarian entry when short interest jumps by at least X pp in 20 sessions.",
    defaultThreshold: 2.0,
    unit: " pp",
    min: 0.5,
    max: 8.0,
    step: 0.5,
  },
  {
    id: "short_cover_drop",
    label: "Short-covering trigger (drop ≥ pp from 20d high)",
    hint: "Long momentum entry when crowded shorts (≥ 2.5% peak) unwind by at least X pp.",
    defaultThreshold: 1.5,
    unit: " pp",
    min: 0.5,
    max: 8.0,
    step: 0.5,
  },
];

/** Downsample equity points evenly to at most ~220 SVG vertices for crisp rendering. */
export function downsampleCurve(
  points: readonly ShortBacktestEquityPoint[],
  maxPoints = 220,
): ShortBacktestEquityPoint[] {
  if (points.length <= maxPoints) return [...points];
  const step = (points.length - 1) / (maxPoints - 1);
  const out: ShortBacktestEquityPoint[] = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(points[Math.round(i * step)]!);
  }
  return out;
}

/**
 * The backtester's settings, series and result, with its usage limits. Both looks draw from
 * this. `?code=`, `?rule=`, `?threshold=`, `?hold=`, `?wait=`, `?lag=` and `?bps=` set its start.
 */
export function useShortBacktest() {
  const searchParams = useSearchParams();
  const initialCode = useMemo(() => {
    const raw = (searchParams?.get("code") ?? "PLS").trim().toUpperCase();
    return CODE_RE.test(raw) ? raw : "PLS";
  }, [searchParams]);

  const initialRule = useMemo<ShortRuleKind>(() => {
    const raw = searchParams?.get("rule");
    return RULE_OPTIONS.some((r) => r.id === raw)
      ? (raw as ShortRuleKind)
      : "cross_above_pct";
  }, [searchParams]);

  const parseNumParam = (
    key: string,
    fallback: number,
    min: number,
    max: number,
  ): number => {
    const raw = searchParams?.get(key);
    if (!raw) return fallback;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
  };

  const [tickerInput, setTickerInput] = useState(initialCode);
  const [activeCode, setActiveCode] = useState(initialCode);
  const [rule, setRule] = useState<ShortRuleKind>(initialRule);
  const [threshold, setThreshold] = useState(() => {
    // Each rule has its own range, and the slider and the words show no other level.
    const of = RULE_OPTIONS.find((r) => r.id === initialRule) ?? RULE_OPTIONS[0]!;
    return parseNumParam("threshold", of.defaultThreshold, of.min, of.max);
  });
  const [holdSessions, setHoldSessions] = useState(() =>
    parseNumParam("hold", 60, 15, 120),
  );
  const [cooldownSessions, setCooldownSessions] = useState<number>(
    () => WAIT_OPTIONS.find((days) => String(days) === searchParams?.get("wait")) ?? WAIT,
  );
  const [lagSessions, setLagSessions] = useState(() =>
    parseNumParam("lag", 4, 0, 10),
  );
  const [roundTripBps, setRoundTripBps] = useState(() =>
    parseNumParam("bps", 20, 0, 200),
  );
  const share = useCopied();

  const [shorts, setShorts] = useState<ShortSeriesPoint[]>([]);
  const [prices, setPrices] = useState<PriceSeriesPoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadedTickersRef = useRef<Set<string>>(new Set([initialCode]));

  const tickerGate = useFeatureGate("calculator_ticker");
  const exportGate = useFeatureGate("backtest_export");

  const ruleMeta = useMemo(
    () => RULE_OPTIONS.find((r) => r.id === rule) ?? RULE_OPTIONS[0]!,
    [rule],
  );

  const fetchSeries = useCallback(async (code: string) => {
    setLoading(true);
    setError(null);
    try {
      const [shortRes, priceRes] = await Promise.all([
        fetch(`/api/stocks/short-series?code=${encodeURIComponent(code)}`),
        fetch(
          `/api/market-data/historical?stockCode=${encodeURIComponent(code)}&period=max`,
        ),
      ]);
      if (!shortRes.ok) throw new Error(`Short data unavailable (${shortRes.status})`);
      if (!priceRes.ok) throw new Error(`Price history unavailable (${priceRes.status})`);

      const shortJson = (await shortRes.json()) as { points?: ShortSeriesPoint[] };
      const pricePts = parseHistoricalPricesResponse(await priceRes.json());
      const shortPts = Array.isArray(shortJson.points) ? shortJson.points : [];

      if (shortPts.length === 0 || pricePts.length === 0) {
        setShorts([]);
        setPrices([]);
        setError(`No overlapping ASIC short and price history found for ${code}.`);
      } else {
        setShorts(shortPts);
        setPrices(pricePts);
      }
    } catch {
      setShorts([]);
      setPrices([]);
      setError(`Could not load historical short and price series for ${code}.`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchSeries(activeCode);
  }, [activeCode, fetchSeries]);

  const selectTicker = (raw: string) => {
    const code = raw.trim().toUpperCase();
    if (!CODE_RE.test(code)) {
      setError("Enter a valid ASX ticker (e.g. PLS, BOE, BHP).");
      return;
    }
    if (code === activeCode) return;

    if (!loadedTickersRef.current.has(code)) {
      if (!tickerGate.attemptUse()) return;
      loadedTickersRef.current.add(code);
    }
    setTickerInput(code);
    setActiveCode(code);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    selectTicker(tickerInput);
  };

  const changeRule = (next: ShortRuleKind) => {
    setRule(next);
    const meta = RULE_OPTIONS.find((r) => r.id === next);
    if (meta) setThreshold(meta.defaultThreshold);
  };

  const result = useMemo(() => {
    if (shorts.length === 0 || prices.length === 0) return null;
    return runShortStrategyBacktest(shorts, prices, {
      rule,
      threshold,
      holdSessions,
      cooldownSessions,
      lagSessions,
      roundTripBps,
      initialCapital: 10_000,
    });
  }, [shorts, prices, rule, threshold, holdSessions, cooldownSessions, lagSessions, roundTripBps]);

  const exportCsv = () => {
    if (!result || result.trades.length === 0) return;
    if (!exportGate.attemptUse()) return;
    const csv = backtestTradesToCsv(activeCode, result.trades);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${activeCode}-short-backtest-${rule}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const copyShareLink = async () => {
    const params = new URLSearchParams({
      code: activeCode,
      rule,
      threshold: threshold.toFixed(1),
      hold: String(holdSessions),
      wait: String(cooldownSessions),
      lag: String(lagSessions),
      bps: String(roundTripBps),
      utm_source: "backtest_share",
      utm_medium: "share",
    });
    const shareUrl = `${window.location.origin}/strategies/short-backtest?${params.toString()}`;
    if (!(await share.copy(shareUrl))) {
      // The address bar then holds the link, to be copied from there.
      window.history.replaceState(null, "", `/strategies/short-backtest?${params.toString()}`);
    }
  };

  return {
    tickerInput,
    setTickerInput,
    activeCode,
    selectTicker,
    submit,
    rule,
    ruleMeta,
    changeRule,
    threshold,
    setThreshold,
    holdSessions,
    setHoldSessions,
    cooldownSessions,
    setCooldownSessions,
    lagSessions,
    setLagSessions,
    roundTripBps,
    setRoundTripBps,
    loading,
    error,
    result,
    exportCsv,
    shareLabel: (rest: string) =>
      share.copied ? "Link copied" : share.failed ? "Copy the address bar" : rest,
    shareCopied: share.copied !== null,
    copyShareLink,
    tickerGate,
    exportGate,
  };
}
