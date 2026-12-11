import { BarChart3 } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/@/components/ui/card";
import { Badge } from "~/@/components/ui/badge";
import { type ShortRegimeDistribution } from "~/@/lib/shorts/regime-distribution";
import { cn } from "~/@/lib/utils";

/**
 * Pure server/props-only historical short-interest distribution card.
 * Draws a crisp inline SVG histogram with zero chart-library client JS.
 */
export function ShortRegimeDistributionCard({
  stockCode,
  distribution,
}: {
  stockCode: string;
  distribution: ShortRegimeDistribution;
}) {
  const maxShare = Math.max(
    1,
    ...distribution.histogram.map((b) => b.sharePct),
  );

  return (
    <Card role="region" aria-labelledby="short-regime-heading">
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <CardTitle
              id="short-regime-heading"
              className="flex items-center gap-2 text-lg"
            >
              <BarChart3 className="h-5 w-5 text-primary" aria-hidden />
              Historical Short-Interest Regime &amp; Distribution
            </CardTitle>
            <CardDescription className="mt-1">
              Where {stockCode}&apos;s current{" "}
              {distribution.currentPct.toFixed(2)}% reading sits across{" "}
              {distribution.observations.toLocaleString("en-AU")} ASIC sessions
              ({distribution.firstDate} to {distribution.latestDate}).
            </CardDescription>
          </div>
          <Badge variant="secondary" className="font-mono tabular-nums">
            {distribution.percentileAllTime.toFixed(0)}th percentile (all-time)
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Key distribution summary tiles */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
          <div className="rounded-lg border bg-muted/30 p-2.5">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Median
            </p>
            <p className="mt-0.5 text-sm font-bold tabular-nums">
              {distribution.medianPct.toFixed(2)}%
            </p>
          </div>
          <div className="rounded-lg border bg-muted/30 p-2.5">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              IQR (P25–P75)
            </p>
            <p className="mt-0.5 text-sm font-bold tabular-nums">
              {distribution.p25Pct.toFixed(1)}–{distribution.p75Pct.toFixed(1)}%
            </p>
          </div>
          <div className="rounded-lg border bg-muted/30 p-2.5">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              90th Pct / Max
            </p>
            <p className="mt-0.5 text-sm font-bold tabular-nums">
              {distribution.p90Pct.toFixed(1)}% / {distribution.maxPct.toFixed(1)}%
            </p>
          </div>
          <div className="rounded-lg border bg-muted/30 p-2.5">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              3Y Percentile
            </p>
            <p className="mt-0.5 text-sm font-bold tabular-nums">
              {distribution.percentile3Y !== null
                ? `${distribution.percentile3Y.toFixed(0)}th`
                : "—"}
            </p>
          </div>
          <div className="rounded-lg border bg-muted/30 p-2.5">
            <p className="text-[11px] uppercase tracking-wider text-muted-foreground">
              Z-Score
            </p>
            <p className="mt-0.5 text-sm font-bold tabular-nums">
              {distribution.zScore !== null
                ? `${distribution.zScore >= 0 ? "+" : ""}${distribution.zScore.toFixed(2)}σ`
                : "—"}
            </p>
          </div>
        </div>

        {/* Pure SVG 16-bin histogram (zero client bundle impact) */}
        <div className="rounded-lg border bg-card/50 p-3">
          <div className="flex items-center justify-between text-[11px] text-muted-foreground mb-2">
            <span>Session frequency across short-interest range</span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2 w-2 rounded-sm bg-primary" />
              Current reading ({distribution.currentPct.toFixed(2)}%)
            </span>
          </div>
          <svg
            viewBox="0 0 320 72"
            className="h-20 w-full overflow-visible"
            role="img"
            aria-label={`Historical short interest histogram for ${stockCode}, current level ${distribution.currentPct.toFixed(2)}%`}
          >
            {distribution.histogram.map((bin, idx) => {
              const barH = Math.max(2, (bin.sharePct / maxShare) * 56);
              const x = idx * 20 + 2;
              const y = 60 - barH;
              return (
                <rect
                  key={`${bin.from}-${idx}`}
                  x={x}
                  y={y}
                  width={16}
                  height={barH}
                  rx={2}
                  className={
                    bin.containsCurrent
                      ? "fill-primary"
                      : "fill-muted-foreground/30"
                  }
                >
                  <title>{`${bin.from.toFixed(1)}%–${bin.to.toFixed(1)}%: ${bin.count} sessions (${bin.sharePct.toFixed(1)}%)`}</title>
                </rect>
              );
            })}
            <text
              x={2}
              y={71}
              className="fill-muted-foreground font-mono text-[8px]"
            >
              {distribution.minPct.toFixed(1)}%
            </text>
            <text
              x={160}
              y={71}
              textAnchor="middle"
              className="fill-muted-foreground font-mono text-[8px]"
            >
              Med {distribution.medianPct.toFixed(1)}%
            </text>
            <text
              x={318}
              y={71}
              textAnchor="end"
              className="fill-muted-foreground font-mono text-[8px]"
            >
              {distribution.maxPct.toFixed(1)}%
            </text>
          </svg>
        </div>

        {/* Regime buckets */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {distribution.buckets.map((bucket) => (
            <div
              key={bucket.id}
              className={cn(
                "rounded-md border px-2.5 py-2 text-xs",
                bucket.isCurrent
                  ? "border-primary bg-primary/10 font-medium"
                  : "bg-card/40 text-muted-foreground",
              )}
            >
              <div className="flex items-center justify-between gap-1">
                <span>{bucket.label}</span>
                {bucket.isCurrent && (
                  <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                )}
              </div>
              <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-foreground">
                {bucket.sharePct.toFixed(0)}%
              </p>
              <p className="text-[10px] text-muted-foreground">
                {bucket.days.toLocaleString("en-AU")} days
              </p>
            </div>
          ))}
        </div>
      </CardContent>
    </Card>
  );
}
