"use client";

import { useMemo } from "react";
import Link from "next/link";
import { Bell, Download, Play } from "lucide-react";
import {
  type ShortBacktestEquityPoint,
  type ShortRuleKind,
} from "~/@/lib/shorts/short-backtest-engine";
import {
  FunnelGatePrompt,
  UsageMeterPill,
} from "~/@/components/funnel/funnel-gate-prompt";
import { cn } from "~/@/lib/utils";
import {
  QUICK_TICKERS,
  RULE_OPTIONS,
  downsampleCurve,
  useShortBacktest,
} from "./use-short-backtest";

function formatSigned(value: number | null, suffix = "%"): string {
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

export function ShortBacktestSandbox() {
  const {
    tickerInput,
    setTickerInput,
    activeCode,
    selectTicker,
    submit: handleSubmit,
    rule,
    ruleMeta,
    changeRule: handleRuleChange,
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
    exportCsv: handleExportCsv,
    shareLabel,
    copyShareLink: handleCopyShareLink,
    tickerGate,
    exportGate,
  } = useShortBacktest();

  return (
    <div className="min-w-0 max-w-full space-y-6 overflow-x-hidden">
      {/* Control console */}
      <section
        aria-label="Backtest parameters"
        className="min-w-0 rounded-md border border-border/60 bg-card p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/50 pb-3">
          <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
              <span>ASX Ticker</span>
              <input
                value={tickerInput}
                onChange={(e) => setTickerInput(e.target.value.toUpperCase())}
                maxLength={6}
                placeholder="PLS"
                aria-label="ASX stock ticker"
                className="h-8 w-24 rounded-sm border border-border/70 bg-background px-2.5 font-mono text-xs font-semibold uppercase text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
              />
            </label>
            <button
              type="submit"
              className="inline-flex h-8 items-center gap-1.5 rounded-sm bg-primary px-3 font-mono text-xs font-semibold text-primary-foreground transition-opacity hover:opacity-90"
            >
              <Play className="h-3 w-3" aria-hidden />
              Run
            </button>
          </form>

          <div className="flex flex-wrap items-center gap-1.5">
            {QUICK_TICKERS.map((code) => (
              <button
                key={code}
                type="button"
                onClick={() => selectTicker(code)}
                className={cn(
                  "rounded-sm border px-2 py-1 font-mono text-[11px] transition-colors",
                  activeCode === code
                    ? "border-primary bg-primary/15 font-semibold text-foreground"
                    : "border-border/60 bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                {code}
              </button>
            ))}
            <UsageMeterPill usage={tickerGate.usage} />
            <button
              type="button"
              onClick={() => void handleCopyShareLink()}
              className="rounded-sm border border-border/70 bg-background px-2 py-1 font-mono text-[11px] text-foreground hover:bg-muted transition-colors"
            >
              {shareLabel("Share rule")}
            </button>
            <Link
              href={`/alerts?stock=${encodeURIComponent(activeCode)}`}
              prefetch={false}
              className="rounded-sm border border-primary/40 bg-primary/10 px-2 py-1 font-mono text-[11px] font-medium text-primary hover:bg-primary/20 transition-colors"
            >
              Alert on {activeCode}
            </Link>
          </div>
        </div>

        {tickerGate.blockedGate ? (
          <FunnelGatePrompt
            gate={tickerGate.blockedGate}
            feature="calculator_ticker"
            used={tickerGate.usage.used}
            limit={tickerGate.usage.limit}
            onDismiss={tickerGate.dismissGate}
          />
        ) : null}

        <div className="grid min-w-0 gap-4 md:grid-cols-2 lg:grid-cols-4">
          <label className="flex min-w-0 flex-col gap-1 font-mono text-[11px] text-muted-foreground">
            <span>Entry Rule</span>
            <select
              value={rule}
              onChange={(e) => handleRuleChange(e.target.value as ShortRuleKind)}
              className="h-8 w-full max-w-full truncate rounded-sm border border-border/70 bg-background px-2 font-mono text-xs text-foreground"
            >
              {RULE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <span className="font-sans text-[11px] leading-snug text-muted-foreground">
              {ruleMeta.hint}
            </span>
          </label>

          <label className="flex min-w-0 flex-col gap-1 font-mono text-[11px] text-muted-foreground">
            <span className="flex justify-between">
              <span>Threshold</span>
              <span className="font-semibold tabular-nums text-foreground">
                {threshold.toFixed(1)}
                {ruleMeta.unit}
              </span>
            </span>
            <input
              type="range"
              min={ruleMeta.min}
              max={ruleMeta.max}
              step={ruleMeta.step}
              value={threshold}
              onChange={(e) => setThreshold(Number(e.target.value))}
              aria-label="Rule threshold"
              className="h-8 w-full accent-primary"
            />
          </label>

          <label className="flex min-w-0 flex-col gap-1 font-mono text-[11px] text-muted-foreground">
            <span className="flex justify-between">
              <span>Hold Window</span>
              <span className="font-semibold tabular-nums text-foreground">
                {holdSessions} sessions
              </span>
            </span>
            <input
              type="range"
              min={15}
              max={120}
              step={5}
              value={holdSessions}
              onChange={(e) => setHoldSessions(Number(e.target.value))}
              aria-label="Holding window in trading sessions"
              className="h-8 w-full accent-primary"
            />
          </label>

          <div className="grid grid-cols-3 gap-2">
            <label className="flex flex-col gap-1 font-mono text-[11px] text-muted-foreground">
              <span>Lag (d)</span>
              <select
                value={lagSessions}
                onChange={(e) => setLagSessions(Number(e.target.value))}
                className="h-8 rounded-sm border border-border/70 bg-background px-1.5 font-mono text-xs text-foreground"
              >
                <option value={4}>T+4</option>
                <option value={5}>T+5</option>
                <option value={0}>T+0</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 font-mono text-[11px] text-muted-foreground">
              <span>Costs</span>
              <select
                value={roundTripBps}
                onChange={(e) => setRoundTripBps(Number(e.target.value))}
                className="h-8 rounded-sm border border-border/70 bg-background px-1.5 font-mono text-xs text-foreground"
              >
                <option value={0}>0 bps</option>
                <option value={20}>20 bps</option>
                <option value={50}>50 bps</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 font-mono text-[11px] text-muted-foreground">
              <span>Cooldown</span>
              <select
                value={cooldownSessions}
                onChange={(e) => setCooldownSessions(Number(e.target.value))}
                className="h-8 rounded-sm border border-border/70 bg-background px-1.5 font-mono text-xs text-foreground"
              >
                <option value={15}>15d</option>
                <option value={30}>30d</option>
                <option value={60}>60d</option>
              </select>
            </label>
          </div>
        </div>
      </section>

      {loading ? (
        // As tall as a screen, so that what follows is not pushed down in view by the result.
        <div
          role="status"
          aria-busy="true"
          className="min-h-screen animate-pulse rounded-md border border-border/60 bg-card"
        />
      ) : error ? (
        <div className="rounded-md border border-border/60 bg-card p-6 text-sm text-muted-foreground">
          {error}
        </div>
      ) : result ? (
        <>
          {/* 6-metric KPI ledger */}
          <dl className="grid grid-cols-2 divide-x divide-y divide-border/60 overflow-hidden rounded-md border border-border/60 bg-card sm:grid-cols-3 lg:grid-cols-6 lg:divide-y-0">
            <div className="p-3.5">
              <dt className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Strategy Return
              </dt>
              <dd
                className={cn(
                  "mt-1 font-mono text-xl font-semibold tabular-nums",
                  retTone(result.metrics.totalReturnPct),
                )}
              >
                {formatSigned(result.metrics.totalReturnPct)}
              </dd>
              <p className="font-mono text-[10px] text-muted-foreground">
                CAGR: {formatSigned(result.metrics.cagrPct)}
              </p>
            </div>
            <div className="p-3.5">
              <dt className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Buy &amp; Hold ({activeCode})
              </dt>
              <dd
                className={cn(
                  "mt-1 font-mono text-xl font-semibold tabular-nums",
                  retTone(result.metrics.benchmarkReturnPct),
                )}
              >
                {formatSigned(result.metrics.benchmarkReturnPct)}
              </dd>
              <p className="font-mono text-[10px] text-muted-foreground">
                Excess: {formatSigned(result.metrics.excessReturnPct)}
              </p>
            </div>
            <div className="p-3.5">
              <dt className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Trades / Win Rate
              </dt>
              <dd className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground">
                {result.metrics.tradeCount}
                <span className="ml-1.5 text-sm font-normal text-muted-foreground">
                  ({result.metrics.winRatePct !== null ? `${result.metrics.winRatePct.toFixed(0)}%` : "—"})
                </span>
              </dd>
              <p className="font-mono text-[10px] text-muted-foreground">
                Avg trade: {formatSigned(result.metrics.avgNetReturnPct)}
              </p>
            </div>
            <div className="p-3.5">
              <dt className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Max Drawdown
              </dt>
              <dd className="mt-1 font-mono text-xl font-semibold tabular-nums text-rose-700 dark:text-rose-400">
                {result.metrics.maxDrawdownPct.toFixed(1)}%
              </dd>
              <p className="font-mono text-[10px] text-muted-foreground">
                B&amp;H DD: {result.metrics.benchmarkMaxDrawdownPct.toFixed(1)}%
              </p>
            </div>
            <div className="p-3.5">
              <dt className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Profit Factor
              </dt>
              <dd className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground">
                {result.metrics.profitFactor !== null
                  ? result.metrics.profitFactor.toFixed(2)
                  : "—"}
              </dd>
              <p className="font-mono text-[10px] text-muted-foreground">
                Gross gains / losses
              </p>
            </div>
            <div className="p-3.5">
              <dt className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
                Time in Market
              </dt>
              <dd className="mt-1 font-mono text-xl font-semibold tabular-nums text-foreground">
                {result.metrics.exposurePct.toFixed(0)}%
              </dd>
              <p className="font-mono text-[10px] text-muted-foreground">
                {result.alignedSessions.toLocaleString("en-AU")} sessions
              </p>
            </div>
          </dl>

          {/* Equity curve SVG */}
          <EquityCurveCard
            code={activeCode}
            curve={result.equityCurve}
            firstDate={result.firstDate}
            latestDate={result.latestDate}
          />

          {/* Trade ledger */}
          <section className="space-y-3 rounded-md border border-border/60 bg-card p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-serif text-lg font-semibold text-foreground">
                  Simulated trade ledger ({result.trades.length})
                </h2>
                <p className="font-mono text-[11px] text-muted-foreground">
                  {activeCode} · $10,000 AUD starting equity · T+{lagSessions} lag · {roundTripBps} bps round-trip costs
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/alerts?stock=${activeCode}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-sm border border-primary/40 bg-primary/10 px-3 font-mono text-xs font-medium text-foreground hover:bg-primary/20"
                >
                  <Bell className="h-3.5 w-3.5" aria-hidden />
                  Alert on {activeCode}
                </Link>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  disabled={result.trades.length === 0}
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
                feature="backtest_export"
                used={exportGate.usage.used}
                limit={exportGate.usage.limit}
                onDismiss={exportGate.dismissGate}
              />
            ) : null}

            {result.trades.length === 0 ? (
              <p className="rounded-sm border border-border/50 bg-muted/20 p-4 text-xs text-muted-foreground">
                No trades triggered on {activeCode} at {threshold.toFixed(1)}
                {ruleMeta.unit}. Lower the threshold slider or switch rule mode to inspect historical signals.
              </p>
            ) : (
              <div className="overflow-x-auto rounded-sm border border-border/50">
                <table className="w-full min-w-[680px] border-collapse text-left font-mono text-xs tabular-nums">
                  <thead>
                    <tr className="border-b border-border/60 bg-muted/20 text-[10px] uppercase tracking-wider text-muted-foreground">
                      <th scope="col" className="px-3 py-2 font-normal">#</th>
                      <th scope="col" className="px-2.5 py-2 font-normal">ASIC Signal</th>
                      <th scope="col" className="px-2.5 py-2 text-right font-normal">Short %</th>
                      <th scope="col" className="px-2.5 py-2 font-normal">Entry (T+{lagSessions})</th>
                      <th scope="col" className="px-2.5 py-2 text-right font-normal">Entry Px</th>
                      <th scope="col" className="px-2.5 py-2 font-normal">Exit</th>
                      <th scope="col" className="px-2.5 py-2 text-right font-normal">Exit Px</th>
                      <th scope="col" className="px-2.5 py-2 text-right font-normal">Held</th>
                      <th scope="col" className="px-3 py-2 text-right font-normal">Net Ret</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40">
                    {[...result.trades].reverse().map((t) => (
                      <tr key={t.seq} className="hover:bg-muted/20">
                        <td className="px-3 py-2 text-muted-foreground">{t.seq}</td>
                        <td className="px-2.5 py-2 text-foreground">{t.signalDate}</td>
                        <td className="px-2.5 py-2 text-right font-semibold text-foreground">
                          {t.signalShortPct.toFixed(2)}%
                        </td>
                        <td className="px-2.5 py-2 text-muted-foreground">{t.entryDate}</td>
                        <td className="px-2.5 py-2 text-right">${t.entryPrice.toFixed(2)}</td>
                        <td className="px-2.5 py-2 text-muted-foreground">
                          {t.open ? `${t.exitDate} (open)` : t.exitDate}
                        </td>
                        <td className="px-2.5 py-2 text-right">${t.exitPrice.toFixed(2)}</td>
                        <td className="px-2.5 py-2 text-right">{t.sessionsHeld}d</td>
                        <td className={cn("px-3 py-2 text-right font-semibold", retTone(t.netReturnPct))}>
                          {formatSigned(t.netReturnPct)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}

      <p className="font-mono text-[11px] leading-relaxed text-muted-foreground">
        Hypothetical single-stock backtest using official ASIC daily short-position
        reports and daily adjusted closes. Does not include dividends, borrow
        costs, or market impact beyond the configured round-trip bps. Past
        hypothetical results do not predict future returns. Not financial advice.
      </p>
    </div>
  );
}

function EquityCurveCard({
  code,
  curve,
  firstDate,
  latestDate,
}: {
  code: string;
  curve: readonly ShortBacktestEquityPoint[];
  firstDate: string | null;
  latestDate: string | null;
}) {
  const pts = useMemo(() => downsampleCurve(curve, 220), [curve]);
  if (pts.length < 2) return null;

  const width = 760;
  const height = 220;
  const padX = 48;
  const padY = 18;
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;

  const values = pts.flatMap((p) => [p.strategyEquity, p.benchmarkEquity]);
  const minVal = Math.min(...values) * 0.95;
  const maxVal = Math.max(...values) * 1.05;
  const span = Math.max(1, maxVal - minVal);

  const xOf = (idx: number) => padX + (idx / (pts.length - 1)) * plotW;
  const yOf = (val: number) => padY + plotH - ((val - minVal) / span) * plotH;

  const stratPath = pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(p.strategyEquity).toFixed(1)}`)
    .join(" ");
  const benchPath = pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${xOf(i).toFixed(1)},${yOf(p.benchmarkEquity).toFixed(1)}`)
    .join(" ");
  const baselineY = yOf(10_000);

  return (
    <section className="rounded-md border border-border/60 bg-card p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-serif text-lg font-semibold text-foreground">
            Growth of $10,000 AUD ({code})
          </h2>
          <p className="font-mono text-[11px] text-muted-foreground">
            {firstDate ?? "—"} to {latestDate ?? "—"} · Strategy sits in cash when flat
          </p>
        </div>
        <div className="flex items-center gap-4 font-mono text-[11px]">
          <span className="inline-flex items-center gap-1.5 text-foreground">
            <span className="inline-block h-0.5 w-4 bg-primary" />
            Short-Interest Rule
          </span>
          <span className="inline-flex items-center gap-1.5 text-muted-foreground">
            <span className="inline-block h-0.5 w-4 border-t border-dashed border-muted-foreground" />
            Buy &amp; Hold {code}
          </span>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-56 w-full overflow-visible"
        role="img"
        aria-label={`Backtest equity curve for ${code} comparing short-interest rule against buy and hold`}
      >
        {/* $10,000 baseline */}
        <line
          x1={padX}
          x2={width - padX}
          y1={baselineY}
          y2={baselineY}
          className="stroke-border"
          strokeDasharray="2 4"
          strokeWidth={1}
        />
        {/* Y-axis bounds */}
        <text x={padX - 6} y={padY + 4} textAnchor="end" className="fill-muted-foreground font-mono text-[10px]">
          ${Math.round(maxVal / 1000)}k
        </text>
        <text x={padX - 6} y={baselineY + 3} textAnchor="end" className="fill-muted-foreground font-mono text-[10px]">
          $10k
        </text>
        <text x={padX - 6} y={height - padY} textAnchor="end" className="fill-muted-foreground font-mono text-[10px]">
          ${Math.round(minVal / 1000)}k
        </text>
        {/* Benchmark dashed line */}
        <path
          d={benchPath}
          fill="none"
          className="stroke-muted-foreground/60"
          strokeWidth={1.5}
          strokeDasharray="4 4"
        />
        {/* Strategy phosphor-amber line */}
        <path
          d={stratPath}
          fill="none"
          className="stroke-primary"
          strokeWidth={2}
        />
        {/* X-axis dates */}
        <text x={padX} y={height - 2} className="fill-muted-foreground font-mono text-[10px]">
          {firstDate ?? ""}
        </text>
        <text x={width - padX} y={height - 2} textAnchor="end" className="fill-muted-foreground font-mono text-[10px]">
          {latestDate ?? ""}
        </text>
      </svg>
    </section>
  );
}
