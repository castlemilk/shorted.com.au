import { ShieldAlert, Wallet } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/@/components/ui/card";
import { Badge } from "~/@/components/ui/badge";
import {
  type CashRunwaySummary,
  type RunwayRiskTier,
} from "~/@/lib/valuation/cash-runway";
import { formatAmount, formatShares } from "~/@/lib/fundamentals/format";
import { cn } from "~/@/lib/utils";

const TIER_META: Record<
  RunwayRiskTier,
  { label: string; badgeClass: string; summary: string }
> = {
  "self-funding": {
    label: "Self-funding",
    badgeClass:
      "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 uplift:border-gain/30 uplift:bg-gain/10 uplift:text-gain",
    summary:
      "Trailing cash flow is positive — operations are funding themselves without relying on cash reserves.",
  },
  comfortable: {
    label: "30+ months runway",
    badgeClass:
      "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30 uplift:border-gain/30 uplift:bg-gain/10 uplift:text-gain",
    summary:
      "Reported cash covers more than 30 months at the trailing annual cash-burn rate.",
  },
  watch: {
    label: "18–30 months runway",
    badgeClass:
      "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30 uplift:border-warn/30 uplift:bg-warn/10 uplift:text-warn",
    summary:
      "Cash reserves cover roughly 1.5–2.5 years at trailing burn; monitor upcoming funding milestones.",
  },
  elevated: {
    label: "9–18 months runway",
    badgeClass:
      "bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/30 uplift:border-warn/60 uplift:bg-warn/20 uplift:text-warn",
    summary:
      "Elevated capital-raise risk — companies in this band often attract short interest ahead of discounted equity placements.",
  },
  critical: {
    label: "< 9 months runway",
    badgeClass: "bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30 uplift:border-loss/30 uplift:bg-loss/10 uplift:text-loss",
    summary:
      "Short cash runway at trailing burn rate — high sensitivity to debt refinancing or equity dilution.",
  },
  unavailable: {
    label: "Insufficient cash-flow data",
    badgeClass: "bg-muted text-muted-foreground border-border",
    summary:
      "Cash balance or trailing cash-flow lines are incomplete for an automated runway estimate.",
  },
};

export function CashRunwayCard({
  stockCode,
  summary,
}: {
  stockCode: string;
  summary: CashRunwaySummary;
}) {
  const meta = TIER_META[summary.riskTier];
  const dilution = summary.shareDilutionPct1Y;

  return (
    <Card role="region" aria-labelledby="cash-runway-heading">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle
              id="cash-runway-heading"
              className="flex items-center gap-2 text-lg"
            >
              {summary.riskTier === "critical" || summary.riskTier === "elevated" ? (
                <ShieldAlert className="h-5 w-5 text-orange-500 uplift:text-warn" aria-hidden />
              ) : (
                <Wallet className="h-5 w-5 text-primary" aria-hidden />
              )}
              Cash Runway &amp; Dilution Risk
            </CardTitle>
            <CardDescription className="mt-1">
              Balance-sheet liquidity, trailing cash burn, and historical share
              count expansion for {stockCode} ({summary.currency}).
            </CardDescription>
          </div>
          {!summary.isFinancial && (
            <Badge variant="outline" className={cn("font-medium", meta.badgeClass)}>
              {meta.label}
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-lg border bg-muted/30 p-3">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Cash &amp; Equivalents
            </p>
            <p className="mt-1 text-base font-bold tabular-nums">
              {summary.cashAndEquivalents !== null
                ? formatAmount(summary.cashAndEquivalents, summary.currency)
                : "—"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {summary.cashAsOf ? `As of ${summary.cashAsOf}` : "Latest balance sheet"}
            </p>
          </div>

          <div className="rounded-lg border bg-muted/30 p-3">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Net Cash / (Debt)
            </p>
            <p
              className={cn(
                "mt-1 text-base font-bold tabular-nums",
                summary.netCash !== null && summary.netCash >= 0
                  ? "text-emerald-600 dark:text-emerald-400 uplift:text-gain"
                  : "text-foreground",
              )}
            >
              {summary.netCash !== null
                ? formatAmount(summary.netCash, summary.currency)
                : "—"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {summary.totalDebt !== null
                ? `Debt: ${formatAmount(summary.totalDebt, summary.currency)}`
                : "Cash less total debt"}
            </p>
          </div>

          <div className="rounded-lg border bg-muted/30 p-3">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Estimated Runway
            </p>
            <p className="mt-1 text-base font-bold tabular-nums">
              {summary.isFinancial
                ? "N/A (Financial)"
                : summary.riskTier === "self-funding"
                  ? "Self-funding"
                  : summary.runwayMonths !== null
                    ? `${summary.runwayMonths.toFixed(1)} mos`
                    : "—"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {summary.burnBasisLabel ?? "Trailing cash flow"}
            </p>
          </div>

          <div className="rounded-lg border bg-muted/30 p-3">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Share Count Change
            </p>
            <p
              className={cn(
                "mt-1 text-base font-bold tabular-nums",
                dilution !== null && dilution > 5
                  ? "text-orange-600 dark:text-orange-400 uplift:text-warn"
                  : dilution !== null && dilution < -0.5
                    ? "text-emerald-600 dark:text-emerald-400 uplift:text-gain"
                    : "text-foreground",
              )}
            >
              {dilution !== null
                ? `${dilution >= 0 ? "+" : ""}${dilution.toFixed(1)}%/yr`
                : "—"}
            </p>
            <p className="text-[11px] text-muted-foreground">
              {summary.latestShares !== null
                ? `${formatShares(summary.latestShares)} shares`
                : "Annualised issuance / buyback"}
            </p>
          </div>
        </div>

        {!summary.isFinancial && (
          <p className="text-xs text-muted-foreground leading-relaxed">
            {meta.summary}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
