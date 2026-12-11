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
import { Badge } from "~/@/components/ui/badge";
import { Button } from "~/@/components/ui/button";
import {
  computeDcfFairValue,
  DEFAULT_TERMINAL_GROWTH_PCT,
  PROJECTION_YEARS,
  solveImpliedGrowthRate,
  type ReverseDcfSeed,
} from "~/@/lib/valuation/reverse-dcf";
import { formatAmount, formatPct } from "~/@/lib/fundamentals/format";
import { cn } from "~/@/lib/utils";

interface ReverseDcfCardProps {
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

  const resetDefaults = () => {
    setGrowthRatePct(initialGrowth);
    setWaccPct(seed.defaultWaccPct);
    setTerminalGrowthPct(DEFAULT_TERMINAL_GROWTH_PCT);
  };

  return (
    <Card role="region" aria-labelledby="reverse-dcf-heading">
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
            <Button asChild variant="outline" size="sm" className="h-8 text-xs">
              <Link href={`/calculators?tab=dcf&code=${encodeURIComponent(seed.stockCode)}`}>
                Full calculator
                <ExternalLink className="h-3 w-3 ml-1.5" aria-hidden />
              </Link>
            </Button>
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
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-red-600 dark:text-red-400",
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
                  <Button
                    key={preset.label}
                    type="button"
                    variant="secondary"
                    size="sm"
                    className="h-7 px-2.5 text-xs"
                    onClick={() => {
                      setGrowthRatePct(Number(preset.g.toFixed(1)));
                      setWaccPct(Number(preset.w.toFixed(2)));
                    }}
                  >
                    {preset.label}
                  </Button>
                ))}
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-muted-foreground"
                onClick={resetDefaults}
              >
                <RotateCcw className="h-3 w-3 mr-1" aria-hidden />
                Reset
              </Button>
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
                  <Badge variant="outline" className="font-mono tabular-nums">
                    {growthRatePct >= 0 ? "+" : ""}
                    {growthRatePct.toFixed(1)}%
                  </Badge>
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
                  <Badge variant="outline" className="font-mono tabular-nums">
                    {waccPct.toFixed(2)}%
                  </Badge>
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
                  <Badge variant="outline" className="font-mono tabular-nums">
                    {terminalGrowthPct.toFixed(1)}%
                  </Badge>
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
