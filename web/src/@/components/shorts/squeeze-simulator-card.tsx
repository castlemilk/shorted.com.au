"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Check, ExternalLink, Flame, RotateCcw, Share2 } from "lucide-react";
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
  buildSqueezeScenarioMatrix,
  simulateShortSqueeze,
  type SqueezeRiskTier,
} from "~/@/lib/shorts/squeeze-model";
import { cn } from "~/@/lib/utils";

export interface SqueezeSimulatorProps {
  stockCode: string;
  reportedShortPositions: number;
  averageDailyVolume20d: number;
  sharePriceAud: number;
  shortInterestPct: number;
  liquidityBand?: string;
  hideCalculatorLink?: boolean;
}

const RISK_STYLES: Record<SqueezeRiskTier, { label: string; className: string }> = {
  low: {
    label: "Low cover pressure",
    className: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 uplift:bg-gain/10 uplift:text-gain uplift:border-gain/30",
  },
  moderate: {
    label: "Moderate cover pressure",
    className: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 uplift:bg-warn/10 uplift:text-warn uplift:border-warn/30",
  },
  elevated: {
    label: "Elevated cover pressure",
    className: "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30 uplift:bg-loss/10 uplift:text-loss uplift:border-loss/30",
  },
  high: {
    label: "High squeeze sensitivity",
    className: "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30 uplift:bg-loss/15 uplift:text-loss uplift:border-loss/50",
  },
};

function fmtAud(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "—";
  if (value >= 1e9) return `A$${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `A$${(value / 1e6).toFixed(1)}M`;
  if (value >= 1e3) return `A$${(value / 1e3).toFixed(0)}K`;
  return `A$${Math.round(value).toLocaleString("en-AU")}`;
}

export function ShortSqueezeSimulatorCard({
  stockCode,
  reportedShortPositions,
  averageDailyVolume20d,
  sharePriceAud,
  shortInterestPct,
  liquidityBand,
  hideCalculatorLink = false,
}: SqueezeSimulatorProps) {
  const [participationRatePct, setParticipationRatePct] = useState(20);
  const [volumeMultiplier, setVolumeMultiplier] = useState(1.0);
  const [forcedCoverPct, setForcedCoverPct] = useState(50);
  const [copiedScenario, setCopiedScenario] = useState(false);
  const [customAdv, setCustomAdv] = useState<number>(
    averageDailyVolume20d > 0 ? Math.round(averageDailyVolume20d) : 500_000,
  );

  const handleShareScenario = async () => {
    if (typeof window === "undefined") return;
    const url = `${window.location.origin}/calculators?tab=squeeze&code=${encodeURIComponent(stockCode)}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopiedScenario(true);
      window.setTimeout(() => setCopiedScenario(false), 2000);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  const effectiveAdv = averageDailyVolume20d > 0 ? averageDailyVolume20d : customAdv;

  const result = useMemo(
    () =>
      simulateShortSqueeze({
        reportedShortPositions,
        averageDailyVolume20d: effectiveAdv,
        sharePriceAud,
        shortInterestPct,
        participationRatePct,
        volumeMultiplier,
        forcedCoverPct,
      }),
    [
      reportedShortPositions,
      effectiveAdv,
      sharePriceAud,
      shortInterestPct,
      participationRatePct,
      volumeMultiplier,
      forcedCoverPct,
    ],
  );

  const matrix = useMemo(
    () =>
      buildSqueezeScenarioMatrix({
        reportedShortPositions,
        averageDailyVolume20d: effectiveAdv,
        sharePriceAud,
        shortInterestPct,
        forcedCoverPct,
      }),
    [reportedShortPositions, effectiveAdv, sharePriceAud, shortInterestPct, forcedCoverPct],
  );

  const riskMeta = result ? RISK_STYLES[result.riskTier] : null;

  return (
    <Card role="region" aria-labelledby="squeeze-simulator-heading">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle
              id="squeeze-simulator-heading"
              className="flex items-center gap-2 text-lg"
            >
              <Flame className="h-5 w-5 text-orange-500 uplift:text-primary" aria-hidden />
              Short Squeeze &amp; Cover-Pressure Simulator
            </CardTitle>
            <CardDescription className="mt-1">
              Stress-test how many ASX trading sessions it takes {stockCode}{" "}
              short sellers to unwind under realistic daily volume participation.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {riskMeta && (
              <Badge variant="outline" className={cn("font-medium", riskMeta.className)}>
                {riskMeta.label}
              </Badge>
            )}
            <button
              type="button"
              onClick={handleShareScenario}
              className="inline-flex h-8 items-center gap-1.5 rounded-md border bg-background px-2.5 text-xs font-medium hover:bg-accent transition-colors"
            >
              {copiedScenario ? (
                <Check className="h-3.5 w-3.5 text-emerald-500 uplift:text-gain" aria-hidden />
              ) : (
                <Share2 className="h-3.5 w-3.5" aria-hidden />
              )}
              {copiedScenario ? "Copied" : "Share"}
            </button>
            {!hideCalculatorLink && (
              <Button asChild variant="outline" size="sm" className="h-8 text-xs">
                <Link href={`/calculators?tab=squeeze&code=${encodeURIComponent(stockCode)}`}>
                  Full calculator
                  <ExternalLink className="h-3 w-3 ml-1.5" aria-hidden />
                </Link>
              </Button>
            )}
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {averageDailyVolume20d <= 0 && (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-dashed bg-muted/30 px-3 py-2 text-xs">
            <span className="text-muted-foreground">
              20-day ADV unavailable — enter assumed daily volume (shares):
            </span>
            <input
              type="number"
              min={1000}
              step={50000}
              value={customAdv}
              onChange={(e) => setCustomAdv(Math.max(1000, Number(e.target.value) || 0))}
              className="h-7 w-32 rounded border bg-background px-2 font-mono text-xs"
            />
          </div>
        )}

        {result ? (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-lg border bg-muted/30 p-3">
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Effective Unwind
                </p>
                <p className="mt-1 text-lg font-bold tabular-nums">
                  {result.effectiveUnwindDays.toFixed(1)} days
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Raw DTC: {result.baselineDaysToCover.toFixed(1)}d
                </p>
              </div>

              <div className="rounded-lg border bg-muted/30 p-3">
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Short Book Value
                </p>
                <p className="mt-1 text-lg font-bold tabular-nums">
                  {fmtAud(result.totalShortValueAud)}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {shortInterestPct.toFixed(2)}% of shares
                </p>
              </div>

              <div className="rounded-lg border bg-muted/30 p-3">
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Daily Buy Pressure
                </p>
                <p className="mt-1 text-lg font-bold tabular-nums">
                  {fmtAud(result.dailyBuyPressureAud)}/d
                </p>
                <p className="text-[11px] text-muted-foreground">
                  at {participationRatePct}% of {volumeMultiplier.toFixed(1)}× ADV
                </p>
              </div>

              <div className="rounded-lg border bg-muted/30 p-3">
                <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
                  Tranche to Cover
                </p>
                <p className="mt-1 text-lg font-bold tabular-nums">
                  {fmtAud(result.forcedCoverValueAud)}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {forcedCoverPct}% of short book
                  {liquidityBand ? ` · ${liquidityBand}` : ""}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="squeeze-participation"
                    className="font-medium text-foreground"
                  >
                    Volume Participation
                  </label>
                  <Badge variant="outline" className="font-mono tabular-nums">
                    {participationRatePct}% of ADV
                  </Badge>
                </div>
                <input
                  id="squeeze-participation"
                  type="range"
                  min={5}
                  max={45}
                  step={5}
                  value={participationRatePct}
                  onChange={(e) => setParticipationRatePct(Number(e.target.value))}
                  className="w-full accent-primary"
                />
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="squeeze-volume-mult"
                    className="font-medium text-foreground"
                  >
                    Volume Surge Multiplier
                  </label>
                  <Badge variant="outline" className="font-mono tabular-nums">
                    {volumeMultiplier.toFixed(1)}× ADV
                  </Badge>
                </div>
                <input
                  id="squeeze-volume-mult"
                  type="range"
                  min={0.5}
                  max={5}
                  step={0.25}
                  value={volumeMultiplier}
                  onChange={(e) => setVolumeMultiplier(Number(e.target.value))}
                  className="w-full accent-primary"
                />
              </div>

              <div className="space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="squeeze-forced-cover"
                    className="font-medium text-foreground"
                  >
                    Shorts Covering
                  </label>
                  <Badge variant="outline" className="font-mono tabular-nums">
                    {forcedCoverPct}%
                  </Badge>
                </div>
                <input
                  id="squeeze-forced-cover"
                  type="range"
                  min={20}
                  max={100}
                  step={10}
                  value={forcedCoverPct}
                  onChange={(e) => setForcedCoverPct(Number(e.target.value))}
                  className="w-full accent-primary"
                />
              </div>
            </div>

            {matrix.length > 0 && (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b bg-muted/40 text-left text-[11px] uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-2 font-medium">Liquidity Regime</th>
                      <th className="px-3 py-2 text-right font-medium">
                        Unwind Days ({forcedCoverPct}% cover)
                      </th>
                      <th className="px-3 py-2 text-right font-medium">Pressure</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {matrix.map((row) => (
                      <tr key={row.label}>
                        <td className="px-3 py-2 font-medium">{row.label}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {row.effectiveUnwindDays.toFixed(1)} sessions
                        </td>
                        <td className="px-3 py-2 text-right capitalize text-muted-foreground">
                          {row.riskTier}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
              <span>
                Based on ASIC reported short positions (T+4) and 20-day average
                ASX volume. Illustrative liquidity stress model only.
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs shrink-0"
                onClick={() => {
                  setParticipationRatePct(20);
                  setVolumeMultiplier(1.0);
                  setForcedCoverPct(50);
                }}
              >
                <RotateCcw className="h-3 w-3 mr-1" aria-hidden />
                Reset
              </Button>
            </div>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            Reported short positions are required to run the cover-pressure
            simulator.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
