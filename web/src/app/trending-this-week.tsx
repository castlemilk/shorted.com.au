import Link from "next/link";
import { TrendingUp, TrendingDown, ArrowRight } from "lucide-react";
import { getTopShortsData } from "~/app/actions/getTopShorts";
import { cn } from "~/@/lib/utils";
import {
  homepageShortMovers,
  weeklyComparisonNote,
  type HomepageShortMover,
  type UncomparedHomepageStock,
} from "~/@/lib/homepage-short-movers";

/**
 * Server-rendered "Trending This Week" section for the homepage.
 * Shows stocks with the biggest short position changes (both increasing and decreasing).
 * Provides additional internal links for SEO and fresh content.
 */
export async function TrendingThisWeek() {
  let movers: HomepageShortMover[] = [];
  let uncompared: UncomparedHomepageStock[] = [];

  try {
    const data = await getTopShortsData("1w", 50, 0);
    const comparisons = homepageShortMovers(data?.timeSeries);
    uncompared = comparisons.uncompared;
    movers = comparisons.comparable
      .filter((stock) => Math.abs(stock.change) > 0.01)
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
      .slice(0, 10);
  } catch {
    return null;
  }

  if (movers.length === 0 && uncompared.length === 0) return null;

  const increasing = movers.filter((m) => m.change > 0).slice(0, 5);
  const decreasing = movers.filter((m) => m.change < 0).slice(0, 5);

  return (
    <section className="container mx-auto px-4 py-6 overflow-hidden">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">
            Trending This Week
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Stocks with the biggest short position changes
          </p>
        </div>
        <Link
          href="/screener"
          className="text-xs text-primary hover:underline inline-flex items-center gap-1"
        >
          Screen all stocks <ArrowRight className="h-3 w-3" />
        </Link>
      </div>

      {uncompared.length > 0 && (
        <ul className="mb-4 divide-y overflow-hidden rounded-lg border">
          {uncompared.map((stock) => (
            <li key={stock.code} className="px-4 py-3">
              <div className="flex items-baseline justify-between gap-3">
                <Link
                  href={`/shorts/${stock.code}`}
                  className="min-w-0 text-sm font-semibold hover:underline"
                >
                  {stock.code}
                </Link>
                <span className="shrink-0 text-sm font-medium tabular-nums">
                  {stock.percent.toFixed(2)}%
                </span>
              </div>
              <p className="mt-1 text-xs text-muted-foreground">
                {weeklyComparisonNote(stock)}
              </p>
            </li>
          ))}
        </ul>
      )}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Rising Short Interest */}
        {increasing.length > 0 && (
          <div className="rounded-lg border border-red-500/20 bg-red-500/5 p-4 uplift:rounded-xl uplift:border-loss/20 uplift:bg-loss/5">
            <div className="flex items-center gap-2 mb-3">
              <TrendingUp className="h-4 w-4 text-red-700 dark:text-red-400 uplift:text-loss" />
              <span className="text-sm font-medium text-red-700 dark:text-red-400 uplift:text-loss">
                Rising Short Interest
              </span>
            </div>
            <div className="space-y-2">
              {increasing.map((stock) => (
                <Link
                  key={stock.code}
                  href={`/shorts/${stock.code}`}
                  className="flex items-center justify-between py-1.5 px-2 rounded hover:bg-red-500/10 transition-colors group uplift:hover:bg-loss/10"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-sm group-hover:text-primary transition-colors">
                      {stock.code}
                    </span>
                    <span className="text-xs text-muted-foreground ml-2 truncate">
                      {stock.name !== stock.code ? stock.name : ""}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 ml-2">
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {stock.percent.toFixed(2)}%
                    </span>
                    <span className="text-xs font-medium text-red-700 dark:text-red-400 tabular-nums uplift:text-loss uplift:font-mono">
                      +{stock.change.toFixed(2)} pp
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}

        {/* Falling Short Interest */}
        {decreasing.length > 0 && (
          <div className="rounded-lg border border-green-500/20 bg-green-500/5 p-4 uplift:rounded-xl uplift:border-gain/20 uplift:bg-gain/5">
            <div className="flex items-center gap-2 mb-3">
              <TrendingDown className="h-4 w-4 text-green-700 dark:text-green-400 uplift:text-gain" />
              <span className="text-sm font-medium text-green-700 dark:text-green-400 uplift:text-gain">
                Falling Short Interest
              </span>
            </div>
            <div className="space-y-2">
              {decreasing.map((stock) => (
                <Link
                  key={stock.code}
                  href={`/shorts/${stock.code}`}
                  className="flex items-center justify-between py-1.5 px-2 rounded hover:bg-green-500/10 transition-colors group uplift:hover:bg-gain/10"
                >
                  <div className="min-w-0 flex-1">
                    <span className="font-semibold text-sm group-hover:text-primary transition-colors">
                      {stock.code}
                    </span>
                    <span className="text-xs text-muted-foreground ml-2 truncate">
                      {stock.name !== stock.code ? stock.name : ""}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 ml-2">
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {stock.percent.toFixed(2)}%
                    </span>
                    <span className={cn(
                      "text-xs font-medium tabular-nums",
                      "text-green-700 dark:text-green-400 uplift:text-gain uplift:font-mono"
                    )}>
                      {stock.change.toFixed(2)} pp
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
