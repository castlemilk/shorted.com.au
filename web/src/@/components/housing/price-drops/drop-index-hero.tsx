"use client";

import {
  describeReading,
  fmtDate,
  fmtPercent,
  indexTrend,
  readingCaption,
  type DropIndexPointView,
} from "@/lib/housing/drop-index-reading";
import { sectionTitle, eyebrow } from "@/lib/typography";
import { cn } from "@/lib/utils";

export { describeReading, readingCaption, type DropIndexPointView };

export interface DropIndexHeroProps {
  points: DropIndexPointView[];
  trackingSince: string;
  /**
   * ISO instant the series' crawl data runs to (GetDropIndexSeries'
   * data_through). An ISO string, not the Timestamp message, so the prop stays
   * serializable across the RSC boundary.
   */
  dataThroughIso?: string;
  /**
   * Serializable formatter key — never pass a formatter function as a prop
   * from a server page (functions cannot cross the RSC boundary). The only
   * value today is "percent"; the prop exists so a server page can select a
   * unit without importing this "use client" module's internals.
   */
  format?: "percent";
}

/**
 * The /price-drops headline: an equal-weighted discounting-rate index over
 * time. Gap days from a crawl outage (isGap: true) are filtered out before
 * plotting rather than drawn as a rate of zero — plotting them would render
 * as a market crash that never happened. Renders null when nothing is left
 * to plot (e.g. an empty or all-gap response).
 */
export function DropIndexHero({
  points,
  trackingSince,
  dataThroughIso,
  format = "percent",
}: DropIndexHeroProps) {
  void format; // reserved for future non-percent grains; documented as a serializable key above

  const plotted = points.filter((p) => !p.isGap);
  const reading = describeReading(points, dataThroughIso);
  if (!reading) return null;

  const { latest } = reading;
  const { earliest, direction, hasEnoughHistoryForDirection, label: directionLabel } =
    indexTrend(plotted, latest, trackingSince);

  return (
    <div className="rounded-xl border border-border bg-card p-6">
      <p className={eyebrow}>Discounting index</p>
      <p
        className={cn(
          "mt-1 text-sm font-medium",
          reading.gapsSince !== undefined || reading.dataTo !== undefined
            ? "text-amber-700 dark:text-amber-400"
            : "text-muted-foreground",
        )}
        data-testid="drop-index-reading-date"
      >
        {readingCaption(reading)}
      </p>
      <div className="mt-2 flex flex-wrap items-baseline gap-3">
        <span className="font-mono text-4xl font-semibold tabular-nums text-foreground">
          {fmtPercent(latest.dropRate)}
        </span>
        <span
          className={cn(
            "text-sm font-medium",
            !hasEnoughHistoryForDirection && "text-muted-foreground",
            hasEnoughHistoryForDirection && direction === "rising" && "text-destructive",
            hasEnoughHistoryForDirection &&
              direction === "falling" &&
              "text-emerald-600 dark:text-emerald-400",
            hasEnoughHistoryForDirection && direction === "flat" && "text-muted-foreground",
          )}
        >
          {directionLabel}
        </span>
      </div>
      <h2 className={cn(sectionTitle, "sr-only")}>Discounting index over time</h2>
      <p className="mt-2 text-sm text-muted-foreground">
        Tracking since {fmtDate(trackingSince || earliest.snapshotDate)} · {latest.panelSuburbs} suburbs ·
        equal-weighted across suburbs
      </p>
      <p className="mt-1 text-xs text-muted-foreground">
        The index averages each suburb&apos;s share of homes cut in the trailing 30 days, so a small
        suburb counts as much as a large one; the &ldquo;share of listings cut&rdquo; tile below pools
        every listing instead, which is why the two figures differ.
      </p>
      <span className="sr-only" data-testid="drop-index-plotted-count">
        {plotted.length}
      </span>
    </div>
  );
}
