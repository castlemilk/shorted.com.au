"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, Download, History } from "lucide-react";
import {
  analyzePeakShortEpisodes,
  episodesToCsv,
  parseHistoricalPricesResponse,
  type PriceSeriesPoint,
  type ShortRuleKind,
  type ShortSeriesPoint,
} from "~/@/lib/shorts/short-backtest-engine";
import { useFeatureGate } from "~/@/hooks/use-feature-gate";
import {
  FunnelGatePrompt,
  UsageMeterPill,
} from "~/@/components/funnel/funnel-gate-prompt";
import { cn } from "~/@/lib/utils";

export interface PeakShortReplayCardProps {
  stockCode: string;
  currentPct: number;
  maxPct: number;
}

const RULE_LABELS: Record<ShortRuleKind, string> = {
  cross_above_pct: "Short % crosses above threshold",
  short_surge_20d: "20-day short surge (pp)",
  short_cover_drop: "Short covering drop from 20d high (pp)",
};

function formatSignedPct(value: number | null, suffix = "%"): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(1)}${suffix}`;
}

function retTone(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "text-muted-foreground";
  if (value > 0.1) return "text-emerald-700 dark:text-emerald-400";
  if (value < -0.1) return "text-rose-700 dark:text-rose-400";
  return "text-muted-foreground";
}

export function PeakShortReplayCard({
  stockCode,
  currentPct,
  maxPct,
}: PeakShortReplayCardProps) {
  const defaultThreshold = useMemo(() => {
    const raw = Math.max(1.5, Math.min(maxPct * 0.95, currentPct * 0.9));
    return Math.round(raw * 2) / 2;
  }, [currentPct, maxPct]);

  const [rule, setRule] = useState<ShortRuleKind>("cross_above_pct");
  const [threshold, setThreshold] = useState<number>(defaultThreshold);
  const [shorts, setShorts] = useState<ShortSeriesPoint[] | null>(null);
  const [prices, setPrices] = useState<PriceSeriesPoint[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const exportGate = useFeatureGate("peak_replay_export");

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    Promise.all([
      fetch(`/api/stocks/short-series?code=${encodeURIComponent(stockCode)}`).then(
        async (res) => {
          if (!res.ok) throw new Error(`short series ${res.status}`);
          const data = (await res.json()) as { points?: ShortSeriesPoint[] };
          return Array.isArray(data.points) ? data.points : [];
        },
      ),
      fetch("/api/market-data/historical", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stockCode, period: "max" }),
      }).then(async (res) => {
        if (!res.ok) throw new Error(`prices ${res.status}`);
        return parseHistoricalPricesResponse(await res.json());
      }),
    ])
      .then(([shortPts, pricePts]) => {
        if (cancelled) return;
        setShorts(shortPts);
        setPrices(pricePts);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setError("Historical price or short series unavailable right now.");
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [stockCode]);

  // Adjust sensible threshold defaults when switching rule modes
  const handleRuleChange = (next: ShortRuleKind) => {
    setRule(next);
    if (next === "cross_above_pct") {
      setThreshold(defaultThreshold);
    } else if (next === "short_surge_20d") {
      setThreshold(1.5);
    } else {
      setThreshold(1.5);
    }
  };

  const replay = useMemo(() => {
    if (!shorts || !prices || shorts.length === 0 || prices.length === 0) {
      return null;
    }
    return analyzePeakShortEpisodes(shorts, prices, {
      rule,
      threshold,
      cooldownSessions: 30,
      lagSessions: 4,
    });
  }, [shorts, prices, rule, threshold]);

  const sliderBounds = useMemo(() => {
    if (rule === "cross_above_pct") {
      return {
        min: 1,
        max: Math.max(5, Math.ceil(maxPct)),
        step: 0.5,
        unit: "%",
      };
    }
    return {
      min: 0.5,
      max: 6,
      step: 0.5,
      unit: " pp",
    };
  }, [rule, maxPct]);

  const handleExport = () => {
    if (!replay || replay.episodes.length === 0) return;
    if (!exportGate.attemptUse()) return;
    const csv = episodesToCsv(stockCode, replay.episodes);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${stockCode}-peak-short-replay.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <section
      aria-labelledby="peak-short-replay-heading"
      className="rounded-md border border-border/60 bg-card p-4 sm:p-5 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/50 pb-3">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-primary">
            Historical Short Replay · T+4 Lag Enforced
          </p>
          <h2
            id="peak-short-replay-heading"
            className="mt-0.5 flex items-center gap-2 font-serif text-lg font-semibold tracking-tight text-foreground"
          >
            <History className="h-4 w-4 text-primary" aria-hidden />
            What happened last time {stockCode} shorts hit this level?
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Tests every non-overlapping historical episode on {stockCode} (30-session
            cooldown) entering 4 trading sessions after ASIC publication.
          </p>
        </div>

        <Link
          href={`/strategies/short-backtest?code=${stockCode}`}
          className="inline-flex items-center gap-1 rounded-sm border border-primary/40 bg-primary/10 px-2.5 py-1.5 font-mono text-xs font-medium text-foreground transition-colors hover:bg-primary/20"
        >
          Full backtester
          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
        </Link>
      </div>

      {/* Controls row */}
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
        <label className="flex flex-col gap-1 font-mono text-[11px] text-muted-foreground">
          <span>Trigger rule</span>
          <select
            value={rule}
            onChange={(e) => handleRuleChange(e.target.value as ShortRuleKind)}
            className="h-8 rounded-sm border border-border/70 bg-background px-2.5 font-mono text-xs text-foreground"
          >
            {(Object.keys(RULE_LABELS) as ShortRuleKind[]).map((k) => (
              <option key={k} value={k}>
                {RULE_LABELS[k]}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1 font-mono text-[11px] text-muted-foreground">
          <span className="flex items-center justify-between">
            <span>Threshold</span>
            <span className="font-semibold tabular-nums text-foreground">
              {threshold.toFixed(1)}
              {sliderBounds.unit}
            </span>
          </span>
          <input
            type="range"
            min={sliderBounds.min}
            max={sliderBounds.max}
            step={sliderBounds.step}
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
            aria-label="Short interest replay threshold"
            className="h-8 w-full accent-primary"
          />
        </label>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleExport}
            disabled={!replay || replay.episodes.length === 0}
            className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-border/70 bg-background px-3 font-mono text-xs font-medium text-foreground hover:border-primary/60 disabled:opacity-50"
          >
            <Download className="h-3.5 w-3.5" aria-hidden />
            Export CSV
          </button>
          <UsageMeterPill usage={exportGate.usage} />
        </div>
      </div>

      {exportGate.blockedGate ? (
        <FunnelGatePrompt
          gate={exportGate.blockedGate}
          feature="peak_replay_export"
          used={exportGate.usage.used}
          limit={exportGate.usage.limit}
          onDismiss={exportGate.dismissGate}
        />
      ) : null}

      {loading ? (
        <div
          role="status"
          aria-busy="true"
          className="h-24 animate-pulse rounded-sm border border-border/40 bg-muted/30"
        />
      ) : error ? (
        <p className="text-xs text-muted-foreground">{error}</p>
      ) : !replay || replay.stats.episodeCount === 0 ? (
        <div className="rounded-sm border border-border/50 bg-muted/20 p-4 text-xs text-muted-foreground">
          No historical episodes matched {threshold.toFixed(1)}
          {sliderBounds.unit} across{" "}
          {replay?.alignedSessions.toLocaleString("en-AU") ?? 0} overlapping
          sessions. Lower the threshold slider to inspect earlier peaks.
        </div>
      ) : (
        <>
          {/* 4-column summary ledger */}
          <dl className="grid grid-cols-2 divide-x divide-y divide-border/50 overflow-hidden rounded-sm border border-border/60 bg-background/60 sm:grid-cols-4 sm:divide-y-0">
            <div className="p-3">
              <dt className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Past episodes
              </dt>
              <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-foreground">
                {replay.stats.episodeCount}
              </dd>
              <p className="font-mono text-[10px] text-muted-foreground">
                {replay.firstDate?.slice(0, 4)}–{replay.latestDate?.slice(0, 4)}
              </p>
            </div>
            <div className="p-3">
              <dt className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                60d Win Rate
              </dt>
              <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-foreground">
                {replay.stats.winRate60dPct !== null
                  ? `${replay.stats.winRate60dPct.toFixed(0)}%`
                  : "—"}
              </dd>
              <p className="font-mono text-[10px] text-muted-foreground">
                30d: {replay.stats.winRate30dPct !== null ? `${replay.stats.winRate30dPct.toFixed(0)}%` : "—"}
              </p>
            </div>
            <div className="p-3">
              <dt className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Median +60d Return
              </dt>
              <dd
                className={cn(
                  "mt-0.5 font-mono text-lg font-semibold tabular-nums",
                  retTone(replay.stats.medianReturn60dPct),
                )}
              >
                {formatSignedPct(replay.stats.medianReturn60dPct)}
              </dd>
              <p className="font-mono text-[10px] text-muted-foreground">
                +90d: {formatSignedPct(replay.stats.medianReturn90dPct)}
              </p>
            </div>
            <div className="p-3">
              <dt className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Avg 60d Short Δ
              </dt>
              <dd className="mt-0.5 font-mono text-lg font-semibold tabular-nums text-foreground">
                {formatSignedPct(replay.stats.avgShortDelta60dPp, " pp")}
              </dd>
              <p className="font-mono text-[10px] text-muted-foreground">
                Mean post-signal unwind
              </p>
            </div>
          </dl>

          {replay.stats.episodeCount < 3 ? (
            <p className="rounded-sm border border-primary/40 bg-primary/5 px-3 py-2 font-mono text-[11px] text-muted-foreground">
              Small sample ({replay.stats.episodeCount} episode
              {replay.stats.episodeCount === 1 ? "" : "s"}). Interpret forward
              return medians with caution.
            </p>
          ) : null}

          {/* Recent episodes table */}
          <div className="overflow-x-auto rounded-sm border border-border/50">
            <table className="w-full min-w-[600px] border-collapse text-left font-mono text-xs tabular-nums">
              <thead>
                <tr className="border-b border-border/60 bg-muted/20 text-[10px] uppercase tracking-wider text-muted-foreground">
                  <th scope="col" className="px-3 py-2 font-normal">
                    ASIC Signal
                  </th>
                  <th scope="col" className="px-2.5 py-2 text-right font-normal">
                    Short %
                  </th>
                  <th scope="col" className="px-2.5 py-2 font-normal">
                    Entry (T+4)
                  </th>
                  <th scope="col" className="px-2.5 py-2 text-right font-normal">
                    Entry Px
                  </th>
                  <th scope="col" className="px-2.5 py-2 text-right font-normal">
                    +30d Ret
                  </th>
                  <th scope="col" className="px-2.5 py-2 text-right font-normal">
                    +60d Ret
                  </th>
                  <th scope="col" className="px-2.5 py-2 text-right font-normal">
                    +90d Ret
                  </th>
                  <th scope="col" className="px-3 py-2 text-right font-normal">
                    +60d Δ SI
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {replay.episodes.slice(0, 8).map((ep) => (
                  <tr key={ep.signalDate} className="hover:bg-muted/20">
                    <td className="px-3 py-2 text-foreground">{ep.signalDate}</td>
                    <td className="px-2.5 py-2 text-right font-semibold text-foreground">
                      {ep.signalShortPct.toFixed(2)}%
                    </td>
                    <td className="px-2.5 py-2 text-muted-foreground">
                      {ep.entryDate}
                    </td>
                    <td className="px-2.5 py-2 text-right text-foreground">
                      ${ep.entryPrice.toFixed(2)}
                    </td>
                    <td className={cn("px-2.5 py-2 text-right", retTone(ep.return30dPct))}>
                      {formatSignedPct(ep.return30dPct)}
                    </td>
                    <td className={cn("px-2.5 py-2 text-right font-medium", retTone(ep.return60dPct))}>
                      {formatSignedPct(ep.return60dPct)}
                    </td>
                    <td className={cn("px-2.5 py-2 text-right", retTone(ep.return90dPct))}>
                      {formatSignedPct(ep.return90dPct)}
                    </td>
                    <td className="px-3 py-2 text-right text-muted-foreground">
                      {formatSignedPct(ep.shortDelta60dPp, " pp")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {replay.episodes.length > 8 ? (
            <p className="font-mono text-[11px] text-muted-foreground">
              Showing 8 most recent of {replay.episodes.length} episodes. Export
              CSV or open the{" "}
              <Link
                href={`/strategies/short-backtest?code=${stockCode}`}
                className="text-primary hover:underline"
              >
                full backtester
              </Link>{" "}
              for the complete trade ledger.
            </p>
          ) : null}
        </>
      )}

      <p className="font-mono text-[10px] text-muted-foreground">
        Hypothetical historical replay using daily close prices and official ASIC
        short reports with T+4 lag. Past patterns do not predict future returns.
        Not financial advice.
      </p>
    </section>
  );
}
