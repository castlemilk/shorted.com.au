"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Calculator, ExternalLink, RotateCcw } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/@/components/ui/card";
import {
  buildDcfSensitivityMatrix,
  computeDcfFairValue,
  DEFAULT_TERMINAL_GROWTH_PCT,
  PROJECTION_YEARS,
  solveImpliedGrowthRate,
  type ReverseDcfSeed,
} from "~/@/lib/valuation/reverse-dcf";
import { formatAmount, formatPct } from "~/@/lib/fundamentals/format";
import { cn } from "~/@/lib/utils";

export interface ReverseDcfCardProps {
  seed: ReverseDcfSeed;
  /** Hide the link to the standalone calculator when already rendered on `/calculators`. */
  hideCalculatorLink?: boolean;
}

export function ReverseDcfCard({
  seed,
  hideCalculatorLink = false,
}: ReverseDcfCardProps) {
  const initialGrowth =
    seed.impliedGrowthPct !== null
      ? Math.max(-15, Math.min(35, Math.round(seed.impliedGrowthPct * 2) / 2))
      : 6;

  const [growthRatePct, setGrowthRatePct] = useState<number>(initialGrowth);
  const [waccPct, setWaccPct] = useState<number>(seed.defaultWaccPct);
  const [terminalGrowthPct, setTerminalGrowthPct] = useState<number>(
    seed.defaultTerminalGrowthPct,
  );

  const liveImpliedGrowth = useMemo(() => {
    if (
      Boolean(seed.unavailableReason) ||
      seed.baseCashFlow === null ||
      seed.marketCapAud === null ||
      seed.sharesOutstanding === null
    ) {
      return null;
    }
    return solveImpliedGrowthRate({
      baseCashFlow: seed.baseCashFlow,
      netDebt: seed.netDebt,
      marketCap: seed.marketCapAud,
      sharesOutstanding: seed.sharesOutstanding,
      waccPct,
      terminalGrowthPct,
    });
  }, [seed, waccPct, terminalGrowthPct]);

  const result = useMemo(() => {
    if (
      Boolean(seed.unavailableReason) ||
      seed.baseCashFlow === null ||
      seed.sharesOutstanding === null
    ) {
      return null;
    }
    return computeDcfFairValue({
      baseCashFlow: seed.baseCashFlow,
      netDebt: seed.netDebt,
      sharesOutstanding: seed.sharesOutstanding,
      growthRatePct,
      waccPct,
      terminalGrowthPct,
    });
  }, [seed, growthRatePct, waccPct, terminalGrowthPct]);

  const upsidePct =
    result && seed.sharePriceAud && seed.sharePriceAud > 0
      ? ((result.fairValuePerShare - seed.sharePriceAud) / seed.sharePriceAud) *
        100
      : null;

  const sensitivityMatrix = useMemo(
    () =>
      buildDcfSensitivityMatrix({
        seed,
        growthRatePct,
        centerWaccPct: waccPct,
        centerTerminalGrowthPct: terminalGrowthPct,
      }),
    [seed, growthRatePct, waccPct, terminalGrowthPct],
  );

  const resetDefaults = () => {
    setGrowthRatePct(initialGrowth);
    setWaccPct(seed.defaultWaccPct);
    setTerminalGrowthPct(DEFAULT_TERMINAL_GROWTH_PCT);
  };

  return (
    <Card role="region" aria-labelledby="reverse-dcf-heading" className="min-w-0 overflow-hidden">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle
              id="reverse-dcf-heading"
              className="flex items-center gap-2 text-lg"
            >
              <Calculator className="h-5 w-5 text-primary" aria-hidden />
              Reverse-DCF &amp; Scenario Model
            </CardTitle>
            <CardDescription className="mt-1">
              Estimates what {PROJECTION_YEARS}-year cash-flow growth{" "}
              {seed.stockCode}&apos;s current share price implies, anchored to
              the RBA cash rate ({seed.rbaCashRatePct.toFixed(2)}%
              {seed.rbaAsOf ? ` as of ${seed.rbaAsOf}` : ""}).
            </CardDescription>
          </div>
          {!hideCalculatorLink && (
            <Link
              href={`/calculators?tab=dcf&code=${encodeURIComponent(seed.stockCode)}`}
              className="inline-flex h-8 items-center justify-center rounded-md border border-input bg-background px-3 text-xs font-medium shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground"
            >
              Full calculator
              <ExternalLink className="h-3 w-3 ml-1.5" aria-hidden />
            </Link>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {seed.unavailableReason ? (
          <p className="text-sm text-muted-foreground leading-relaxed">
            {seed.unavailableReason}
          </p>
        ) : (
          <>
            {/* Headline readout */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border bg-muted/30 p-3">
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Market-implied CAGR
                </p>
                <p className="mt-1 text-lg font-bold tabular-nums">
                  {liveImpliedGrowth !== null
                    ? `${liveImpliedGrowth >= 0 ? "+" : ""}${liveImpliedGrowth.toFixed(1)}%`
                    : "Out of range"}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {PROJECTION_YEARS}Y FCF growth priced in
                </p>
              </div>

              <div className="rounded-lg border bg-muted/30 p-3">
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Scenario Fair Value
                </p>
                <p className="mt-1 text-lg font-bold tabular-nums">
                  {result ? `A$${result.fairValuePerShare.toFixed(2)}` : "—"}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  vs{" "}
                  {seed.sharePriceAud
                    ? `A$${seed.sharePriceAud.toFixed(2)} close`
                    : "last close"}
                </p>
              </div>

              <div className="rounded-lg border bg-muted/30 p-3">
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Implied Gap
                </p>
                <p
                  className={cn(
                    "mt-1 text-lg font-bold tabular-nums",
                    upsidePct !== null && upsidePct >= 0
                      ? "text-emerald-600 dark:text-emerald-400 uplift:text-gain"
                      : "text-red-600 dark:text-red-400 uplift:text-loss",
                  )}
                >
                  {upsidePct !== null
                    ? `${upsidePct >= 0 ? "+" : ""}${upsidePct.toFixed(1)}%`
                    : "—"}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  vs current price
                </p>
              </div>

              <div className="rounded-lg border bg-muted/30 p-3">
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Base {seed.baseCashFlowLabel ?? "Cash Flow"}
                </p>
                <p className="mt-1 text-lg font-bold tabular-nums">
                  {seed.baseCashFlow !== null
                    ? formatAmount(seed.baseCashFlow, seed.currency)
                    : "—"}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {seed.basisPeriodEnd ?? "Latest period"}
                </p>
              </div>
            </div>

            {/* Scenario preset pills */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-muted-foreground mr-1">
                  Presets:
                </span>
                {[
                  {
                    label: "Bear",
                    g: Math.max(-10, (liveImpliedGrowth ?? 6) - 6),
                    w: Math.min(14, seed.defaultWaccPct + 1.5),
                  },
                  {
                    label: "Market-implied",
                    g: liveImpliedGrowth ?? 6,
                    w: seed.defaultWaccPct,
                  },
                  {
                    label: "Bull",
                    g: Math.min(30, (liveImpliedGrowth ?? 6) + 5),
                    w: Math.max(7.5, seed.defaultWaccPct - 0.75),
                  },
                ].map((preset) => (
                  <button
                    key={preset.label}
                    type="button"
                    className="inline-flex h-7 items-center justify-center rounded-md bg-secondary px-2.5 text-xs font-medium text-secondary-foreground shadow-sm transition-colors hover:bg-secondary/80"
                    onClick={() => {
                      setGrowthRatePct(Number(preset.g.toFixed(1)));
                      setWaccPct(Number(preset.w.toFixed(2)));
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="inline-flex h-7 items-center justify-center rounded-md px-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                onClick={resetDefaults}
              >
                <RotateCcw className="h-3 w-3 mr-1" aria-hidden />
                Reset
              </button>
            </div>

            {/* Interactive sliders */}
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="dcf-growth-rate"
                    className="font-medium text-foreground"
                  >
                    {PROJECTION_YEARS}Y Cash Flow CAGR
                  </label>
                  <span className="inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums">
                    {growthRatePct >= 0 ? "+" : ""}
                    {growthRatePct.toFixed(1)}%
                  </span>
                </div>
                <input
                  id="dcf-growth-rate"
                  type="range"
                  min={-15}
                  max={35}
                  step={0.5}
                  value={growthRatePct}
                  onChange={(e) => setGrowthRatePct(Number(e.target.value))}
                  className="w-full accent-primary"
                />
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="dcf-wacc"
                    className="font-medium text-foreground"
                  >
                    Discount Rate (WACC)
                  </label>
                  <span className="inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums">
                    {waccPct.toFixed(2)}%
                  </span>
                </div>
                <input
                  id="dcf-wacc"
                  type="range"
                  min={6.5}
                  max={16}
                  step={0.25}
                  value={waccPct}
                  onChange={(e) => setWaccPct(Number(e.target.value))}
                  className="w-full accent-primary"
                />
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="dcf-terminal-growth"
                    className="font-medium text-foreground"
                  >
                    Terminal Growth
                  </label>
                  <span className="inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums">
                    {terminalGrowthPct.toFixed(1)}%
                  </span>
                </div>
                <input
                  id="dcf-terminal-growth"
                  type="range"
                  min={0}
                  max={4.5}
                  step={0.25}
                  value={terminalGrowthPct}
                  onChange={(e) => setTerminalGrowthPct(Number(e.target.value))}
                  className="w-full accent-primary"
                />
              </div>
            </div>

            {/* WACC x Terminal Growth Sensitivity Heatmap */}
            {sensitivityMatrix && (
              <div className="min-w-0 space-y-2 rounded-lg border bg-muted/20 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-foreground">
                    Sensitivity Matrix (WACC × Terminal Growth)
                  </p>
                  <p className="text-[11px] text-muted-foreground">
                    Fair value per share at {growthRatePct >= 0 ? "+" : ""}
                    {growthRatePct.toFixed(1)}% CAGR — click any cell to apply
                  </p>
                </div>
                <div className="w-full max-w-full overflow-x-auto">
                  <table className="w-full text-[11px] tabular-nums border-collapse">
                    <thead>
                      <tr className="text-muted-foreground">
                        <th className="py-1 pr-2 text-left font-medium">
                          WACC \ TG
                        </th>
                        {sensitivityMatrix.terminalGrowthSteps.map((tg) => (
                          <th
                            key={tg}
                            className="px-1.5 py-1 text-center font-mono font-medium"
                          >
                            {tg.toFixed(1)}%
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {sensitivityMatrix.rows.map((cells, rowIdx) => {
                        const rowWacc = sensitivityMatrix.waccSteps[rowIdx];
                        return (
                          <tr key={rowWacc}>
                            <th className="py-1 pr-2 text-left font-mono font-medium text-muted-foreground">
                              {rowWacc !== undefined
                                ? `${rowWacc.toFixed(2)}%`
                                : "—"}
                            </th>
                            {cells.map((cell) => {
                              const tone =
                                cell.upsidePct === null
                                  ? "bg-muted/30 text-muted-foreground"
                                  : cell.upsidePct >= 20
                                    ? "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 uplift:bg-gain/20 uplift:text-gain"
                                    : cell.upsidePct >= 0
                                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 uplift:bg-gain/10 uplift:text-gain"
                                      : cell.upsidePct <= -20
                                        ? "bg-red-500/20 text-red-700 dark:text-red-300 uplift:bg-loss/20 uplift:text-loss"
                                        : "bg-red-500/10 text-red-700 dark:text-red-400 uplift:bg-loss/10 uplift:text-loss";
                              return (
                                <td key={cell.terminalGrowthPct} className="p-0.5">
                                  <button
                                    type="button"
                                    disabled={cell.fairValuePerShare === null}
                                    onClick={() => {
                                      setWaccPct(cell.waccPct);
                                      setTerminalGrowthPct(
                                        cell.terminalGrowthPct,
                                      );
                                    }}
                                    title={
                                      cell.fairValuePerShare !== null
                                        ? `WACC ${cell.waccPct.toFixed(2)}%, TG ${cell.terminalGrowthPct.toFixed(1)}% → A$${cell.fairValuePerShare.toFixed(2)}${cell.upsidePct !== null ? ` (${cell.upsidePct >= 0 ? "+" : ""}${cell.upsidePct.toFixed(1)}%)` : ""}`
                                        : "WACC must exceed terminal growth"
                                    }
                                    className={cn(
                                      "w-full rounded px-1.5 py-1 text-center font-mono transition-all hover:ring-1 hover:ring-primary/60 disabled:opacity-40 disabled:cursor-not-allowed",
                                      tone,
                                      cell.isActive &&
                                        "ring-2 ring-primary font-semibold",
                                    )}
                                  >
                                    {cell.fairValuePerShare !== null
                                      ? `A$${cell.fairValuePerShare.toFixed(2)}`
                                      : "—"}
                                  </button>
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Model note: {PROJECTION_YEARS}-year DCF using{" "}
              {seed.baseCashFlowLabel?.toLowerCase() ?? "free cash flow"} and net
              debt of {formatAmount(seed.netDebt, seed.currency)}. Terminal value
              represents{" "}
              {result ? formatPct(result.terminalSharePct) : "—"} of enterprise
              value. General analytical illustration only — not financial advice.
            </p>
          </>
        )}
      </CardContent>
    </Card>
  );
}
