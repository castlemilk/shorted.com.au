"use client";

import Link from "next/link";
import {
  Bell,
  Check,
  Download,
  LoaderCircle,
  Mail,
  ShieldAlert,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { Card } from "~/@/components/ui/card";
import { Button } from "~/@/components/ui/button";
import { FunnelGatePrompt } from "~/@/components/funnel/funnel-gate-prompt";
import { shortsNotLoaded, type HoldingShortExposure } from "./portfolio-short-brief";
import { PortfolioDigestDialog } from "./portfolio-digest-dialog";
import { usePortfolioBrief } from "./use-portfolio-brief";

interface PortfolioShortBriefCardProps {
  exposures: readonly HoldingShortExposure[];
  loadingShorts: boolean;
  /** Codes whose short figures did not load, which is not the same as having none. */
  failedShorts?: readonly string[];
}

export function PortfolioShortBriefCard({
  exposures,
  loadingShorts,
  failedShorts = [],
}: PortfolioShortBriefCardProps) {
  const {
    summary,
    isPremium,
    exportGate,
    showPremiumGate,
    setShowPremiumGate,
    batchMonitoring,
    batchMessage,
    exported,
    digestOpen,
    setDigestOpen,
    handleRunAiBrief,
    handleMonitorAll,
    handleExportDossier,
  } = usePortfolioBrief(exposures);

  if (exposures.length === 0) {
    return null;
  }

  const failed = !loadingShorts && failedShorts.length > 0;
  const noneLoaded = failed && summary.coveredCount === 0;

  return (
    <Card className="mb-8 border-primary/30 bg-card/90 p-5 space-y-4">
      <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
        <div className="space-y-1">
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.15em] text-primary flex items-center gap-1.5">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden />
            Portfolio Short-Exposure &amp; Smart-Money Brief
          </p>
          <h2 className="text-lg font-semibold text-foreground">
            Monitor institutional short pressure across your holdings
          </h2>
          <p className="text-xs text-muted-foreground">
            {summary.latestAsOfDate
              ? `Grounded in ASIC T+4 short position data as of ${summary.latestAsOfDate}. Missing readings are never coerced to zero.`
              : "Live ASIC T+4 short position check for your ASX portfolio."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Button
            size="sm"
            onClick={handleRunAiBrief}
            className="font-mono text-xs"
          >
            <Sparkles className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            AI Risk Brief
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={batchMonitoring}
            onClick={() => void handleMonitorAll()}
            className="font-mono text-xs"
          >
            {batchMonitoring ? (
              <LoaderCircle className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <Bell className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            )}
            Monitor All (+1.5pp)
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setDigestOpen(true)}
            className="font-mono text-xs"
          >
            <Mail className="mr-1.5 h-3.5 w-3.5" aria-hidden />
            Email Digest
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleExportDossier}
            className="font-mono text-xs"
          >
            {exported ? (
              <>
                <Check className="mr-1.5 h-3.5 w-3.5 text-primary" aria-hidden />
                Saved (.md)
              </>
            ) : (
              <>
                <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                Export Brief (.md)
              </>
            )}
          </Button>
        </div>
      </div>

      {/* 3 crisp risk metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-lg border border-border/70 bg-background/60 px-3.5 py-2.5">
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Value-Weighted Short %
          </p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-foreground">
            {loadingShorts
              ? "…"
              : summary.weightedShortPct !== null
                ? `${summary.weightedShortPct.toFixed(2)}%`
                : "Unavailable"}
          </p>
          <p className="font-mono text-[10px] text-muted-foreground">
            {summary.coveredCount} of {summary.totalCount} holdings covered
          </p>
        </div>

        <div className="rounded-lg border border-border/70 bg-background/60 px-3.5 py-2.5">
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Most Shorted Holding
          </p>
          {summary.mostShorted?.shortPct != null ? (
            <div className="mt-1 flex items-baseline gap-2">
              <Link
                href={`/shorts/${summary.mostShorted.symbol}`}
                prefetch={false}
                className="font-mono text-xl font-bold text-primary hover:underline"
              >
                {summary.mostShorted.symbol}
              </Link>
              <span className="font-mono text-sm font-semibold tabular-nums text-amber-400">
                {summary.mostShorted.shortPct.toFixed(2)}%
              </span>
            </div>
          ) : (
            <p className="mt-1 font-mono text-xl font-bold text-muted-foreground">
              {loadingShorts ? "…" : "—"}
            </p>
          )}
          <p className="font-mono text-[10px] text-muted-foreground">
            Click ticker for Appendix 3Y &amp; Form 604 register
          </p>
        </div>

        <div className="rounded-lg border border-border/70 bg-background/60 px-3.5 py-2.5">
          <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">
            Rising Short Pressure (30d)
          </p>
          <p className="mt-1 font-mono text-xl font-bold tabular-nums text-foreground flex items-center gap-1.5">
            {loadingShorts ? "…" : noneLoaded ? "—" : summary.risingShortHoldings.length}
            {summary.risingShortHoldings.length > 0 && (
              <TrendingUp className="h-4 w-4 text-red-400" aria-hidden />
            )}
          </p>
          <p className="font-mono text-[10px] text-muted-foreground truncate">
            {summary.risingShortHoldings.length > 0
              ? summary.risingShortHoldings.map((h) => h.symbol).join(", ")
              : noneLoaded
                ? "Did not load"
                : "No holdings up ≥ 0.25pp in 30d"}
          </p>
        </div>
      </div>

      {failed && (
        <p
          role="status"
          className="rounded-md border border-border bg-background/60 px-3 py-2 text-sm text-foreground"
        >
          {shortsNotLoaded(failedShorts)}
        </p>
      )}

      {batchMessage && (
        <p className="rounded-md border border-primary/30 bg-primary/10 px-3 py-2 font-mono text-xs text-foreground">
          {batchMessage}{" "}
          <Link href="/alerts" prefetch={false} className="text-primary underline">
            Manage monitors →
          </Link>
        </p>
      )}

      {showPremiumGate && !isPremium && (
        <FunnelGatePrompt
          gate="premium"
          feature="ai_thesis_brief"
          used={0}
          limit={0}
          onDismiss={() => setShowPremiumGate(false)}
        />
      )}

      {exportGate.blockedGate && (
        <FunnelGatePrompt
          gate={exportGate.blockedGate}
          feature="portfolio_stress_export"
          used={exportGate.usage.used}
          limit={exportGate.usage.limit}
          onDismiss={exportGate.dismissGate}
        />
      )}
      <PortfolioDigestDialog
        open={digestOpen}
        onOpenChange={setDigestOpen}
        exposures={exposures}
      />
    </Card>
  );
}
