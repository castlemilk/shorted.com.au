"use client";

import { useState, useCallback, useMemo } from "react";
import dynamic from "next/dynamic";
import { EmbedDialog } from "~/@/components/ui/embed-dialog";
import { IntentPrefetchLink } from "~/@/components/ui/intent-prefetch-link";
import {
  TrendingUp,
  TrendingDown,
  ChartColumn,
  Zap,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  ChevronRight,
  Search,
  Clock,
  TriangleAlert,
} from "lucide-react";
import {
  type TimePeriod,
  PERIOD_LABELS,
  formatPercentage,
  formatChange,
} from "~/@/lib/shorts-calculations";
import {
  getTopRowsForPeriod,
  type SerializedMoversData,
} from "../actions/top/getTopPageData";
import type { TopRow } from "../actions/top/top-rows";
import { cn } from "~/@/lib/utils";
import { pageTitle } from "~/@/lib/typography";
import { Badge } from "~/@/components/ui/badge";
import { Input } from "~/@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/@/components/ui/select";
const MiniSparkline = dynamic(
  () => import("./components/mini-sparkline").then((m) => m.MiniSparkline),
  {
    ssr: false,
    loading: () => <div style={{ width: 180, height: 32 }} />,
  }
);
import { SentimentGauge } from "./components/sentiment-gauge";
import { MoversCard } from "./components/movers-card";
import { IndustryBreakdown } from "./components/industry-breakdown";
import { Map } from "lucide-react";
import { Skeleton } from "~/@/components/ui/skeleton";

// Dynamic import the treemap to reduce initial bundle
const IndustryTreeMapView = dynamic(
  () => import("../treemap/treeMap").then((mod) => mod.IndustryTreeMapView),
  {
    loading: () => (
      <div className="rounded-lg border border-border/60 bg-card/50 p-6">
        <Skeleton className="h-[400px] w-full rounded-xl" />
      </div>
    ),
    ssr: false,
  }
);

interface TopPageClientProps {
  /** The table's rows, projected on the server (toTopRows). */
  initialData: TopRow[];
  initialMoversData: SerializedMoversData;
  initialPeriod: TimePeriod;
  /** Latest ASIC data date (ISO) — rendered as a visible freshness signal. */
  dataAsOf?: string;
}

const TOP_PAGE_CLIENT_ASSET_REVISION = "2026-07-05-cf-static-404";

export function TopPageClient({
  initialData,
  initialMoversData,
  initialPeriod,
  dataAsOf,
}: TopPageClientProps) {
  const [data, setData] = useState<TopRow[]>(initialData);
  const [moversData, setMoversData] = useState<SerializedMoversData>(initialMoversData);
  const [period, setPeriod] = useState<TimePeriod>(initialPeriod);
  const [searchQuery, setSearchQuery] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  // Calculate market stats
  const marketStats = useMemo(() => {
    if (!data.length) return null;

    const avgShortPosition =
      data.reduce((sum, d) => sum + (d.latestShortPosition ?? 0), 0) / data.length;
    const highlyShorted = data.filter((d) => (d.latestShortPosition ?? 0) > 10).length;
    const totalStocks = data.length;
    const topShortPosition = data[0]?.latestShortPosition ?? 0;

    // Calculate market sentiment (inverse of avg short position, normalized)
    const sentiment = Math.max(0, Math.min(100, 100 - avgShortPosition * 5));

    return {
      avgShortPosition,
      highlyShorted,
      totalStocks,
      topShortPosition,
      sentiment,
    };
  }, [data]);

  // Filter data based on search
  const filteredData = useMemo(() => {
    if (!searchQuery.trim()) return data;
    const query = searchQuery.toLowerCase();
    return data.filter(
      (d) =>
        d.productCode?.toLowerCase().includes(query) ||
        d.name?.toLowerCase().includes(query)
    );
  }, [data, searchQuery]);

  // Handle period change - uses cached server action
  const handlePeriodChange = useCallback(async (newPeriod: TimePeriod) => {
    setPeriod(newPeriod);
    setIsLoading(true);
    try {
      // Uses Redis-cached server action for fast response
      const pageData = await getTopRowsForPeriod(newPeriod);
      // A tab open across a deploy can reach a build that answers in another
      // shape, or with nothing (Next 14.2 resolves undefined for an action the
      // build lacks). Keep the rows on screen rather than render that.
      if (!Array.isArray(pageData?.rows) || !pageData.movers) {
        throw new Error(`Unexpected /top data for period ${newPeriod}`);
      }
      setData(pageData.rows);
      setMoversData(pageData.movers);
    } catch (error) {
      console.error("Failed to fetch data:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  return (
    <div className="relative" data-asset-revision={TOP_PAGE_CLIENT_ASSET_REVISION}>
      {/* Hero Section */}
      <section className="relative border-b border-border/40 overflow-hidden" aria-labelledby="hero-title">
        <div className="container mx-auto px-4 py-12 md:py-16 relative z-10">
          {/* Title */}
          <div className="animate-fade-in">
            <div className="flex items-center gap-3 mb-4">
              <div className="h-10 w-1 bg-primary rounded-full" />
              <h1 id="hero-title" className={cn(pageTitle, "lg:text-5xl")}>
                Most Shorted ASX Stocks
              </h1>
            </div>
            <p className="text-muted-foreground text-lg max-w-2xl mb-2">
              The top 100 short positions on the ASX, ranked by short interest
              and updated daily from official ASIC data.
            </p>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {dataAsOf ? (
                <>
                  <span>
                    Short positions as of{" "}
                    <time dateTime={dataAsOf} className="font-medium text-foreground">
                      {new Date(dataAsOf).toLocaleDateString("en-AU", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                    </time>
                  </span>
                  <span aria-hidden="true">•</span>
                </>
              ) : null}
              <span>ASIC data, T+4 trading-day delay</span>
            </div>
          </div>

          {/* Stats Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mt-8 animate-fade-in-delay">
            {/* Market Sentiment */}
            <div className="col-span-2 lg:col-span-1 row-span-2 lg:row-span-1">
              <SentimentGauge value={marketStats?.sentiment ?? 50} />
            </div>

            {/* Top Short Position */}
            <StatCard
              label="Highest Short %"
              value={formatPercentage(marketStats?.topShortPosition ?? 0)}
              icon={<TrendingDown className="h-4 w-4" />}
              color="red"
              subtext={data[0]?.productCode}
            />

            {/* Avg Short Position */}
            <StatCard
              label="Average Short %"
              value={formatPercentage(marketStats?.avgShortPosition ?? 0)}
              icon={<ChartColumn className="h-4 w-4" />}
              color="orange"
              subtext="Across top 100"
            />

            {/* Highly Shorted Count */}
            <StatCard
              label="Highly Shorted"
              value={`${marketStats?.highlyShorted ?? 0}`}
              icon={<TriangleAlert className="h-4 w-4" />}
              color="yellow"
              subtext="Above 10%"
            />
          </div>
        </div>
      </section>

      {/* Movers Section */}
      <section className="border-b border-border/40 bg-muted/30" aria-labelledby="movers-title">
        <div className="container mx-auto px-4 py-8">
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <Zap className="h-5 w-5 text-primary" aria-hidden="true" />
              <h2 id="movers-title" className="text-xl font-semibold">Big Movers</h2>
              <Badge variant="secondary" className="text-xs">
                {PERIOD_LABELS[period]}
              </Badge>
            </div>
            <Select value={period} onValueChange={(v) => handlePeriodChange(v as TimePeriod)}>
              <SelectTrigger className="w-32" aria-label="Select time period for analysis">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1m">1 Month</SelectItem>
                <SelectItem value="3m">3 Months</SelectItem>
                <SelectItem value="6m">6 Months</SelectItem>
                <SelectItem value="1y">1 Year</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <MoversCard
              title="Rising Bears"
              subtitle="Biggest increases in short interest"
              items={moversData.biggestGainers.slice(0, 5)}
              type="gainers"
              isLoading={isLoading}
            />
            <MoversCard
              title="Covering Up"
              subtitle="Biggest decreases in short interest"
              items={moversData.biggestLosers.slice(0, 5)}
              type="losers"
              isLoading={isLoading}
            />
            <MoversCard
              title="Wild Swings"
              subtitle="Most volatile short positions"
              items={moversData.mostVolatile.slice(0, 5)}
              type="volatile"
              isLoading={isLoading}
            />
          </div>
        </div>
      </section>

      {/* Industry Breakdown */}
      <section className="border-b border-border/40" aria-label="Industry Breakdown">
        <div className="container mx-auto px-4 py-8">
          <IndustryBreakdown data={data} />
        </div>
      </section>

      {/* Industry Treemap Visualization */}
      <section className="border-b border-border/40 bg-muted/20" aria-labelledby="treemap-title">
        <div className="container mx-auto px-4 py-8">
          <div className="flex items-center gap-3 mb-6">
            <Map className="h-5 w-5 text-primary" aria-hidden="true" />
            <h2 id="treemap-title" className="text-xl font-semibold">Short Position Heatmap</h2>
            <Badge variant="secondary" className="text-xs">
              Interactive
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground mb-4">
            Visual representation of short positions by industry. Larger tiles indicate higher short interest.
            Click any stock to view detailed analysis.
          </p>
          <div className="rounded-xl overflow-hidden border border-border/60">
            <IndustryTreeMapView
              initialPeriod={period}
              className="m-0 border-0"
            />
          </div>
        </div>
      </section>

      {/* Main Table Section */}
      <section className="container mx-auto px-4 py-8" aria-labelledby="rankings-title">
        {/* Table Controls */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-2">
            <h2 id="rankings-title" className="text-xl font-semibold">Full Rankings</h2>
            <EmbedDialog target={{ kind: "top-shorts", limit: 20 }} />
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <Input
              placeholder="Search by code or name..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="pl-9 w-64"
              aria-label="Search stocks by code or company name"
              type="search"
              autoComplete="off"
            />
          </div>
        </div>

        {/* Table */}
        <div className="rounded-lg border border-border/60 overflow-hidden bg-card/50 backdrop-blur-sm">
          {/* Header */}
          <div
            className="grid grid-cols-[60px_1fr_100px_100px_48px] md:grid-cols-[60px_1fr_120px_120px_160px_48px] gap-4 px-4 py-3 bg-muted/50 border-b border-border/60 text-xs font-medium text-muted-foreground uppercase tracking-wider"
            aria-hidden="true"
          >
            <div className="text-center">Rank</div>
            <div>Stock</div>
            <div className="text-right">Short %</div>
            <div className="text-right">Change</div>
            <div className="hidden md:block text-center">30D Trend</div>
            <div></div>
          </div>

          {/* Rows */}
          <div className="divide-y divide-border/40">
            {filteredData.map((item, index) => {
              const change = item.change;
              const rankChange = Math.sign(change);

              return (
                <IntentPrefetchLink
                  key={item.productCode}
                  href={`/shorts/${item.productCode}`}
                  className="grid grid-cols-[60px_1fr_100px_100px_48px] md:grid-cols-[60px_1fr_120px_120px_160px_48px] gap-4 px-4 py-4 items-center hover:bg-muted/50 transition-colors group"
                >
                  {/* Rank */}
                  <div className="flex items-center justify-center gap-1">
                    <span
                      className={cn(
                        "text-lg font-bold tabular-nums",
                        index < 3 && "text-red-500 uplift:text-primary",
                        index >= 3 && index < 10 && "text-orange-500 uplift:text-foreground",
                        index >= 10 && "text-foreground/70 uplift:text-muted-foreground"
                      )}
                    >
                      {index + 1}
                    </span>
                    {rankChange !== 0 && (
                      <span
                        className={cn(
                          "text-xs",
                          rankChange > 0 && "text-red-500 uplift:text-loss",
                          rankChange < 0 && "text-green-500 uplift:text-gain"
                        )}
                      >
                        {rankChange > 0 ? (
                          <>
                            <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                            <span className="sr-only">Short interest increasing</span>
                          </>
                        ) : (
                          <>
                            <ArrowDownRight className="h-3 w-3" aria-hidden="true" />
                            <span className="sr-only">Short interest decreasing</span>
                          </>
                        )}
                      </span>
                    )}
                  </div>

                  {/* Stock Info */}
                  <div className="min-w-0">
                    <div className="font-semibold text-foreground group-hover:text-primary transition-colors">
                      {item.productCode}
                    </div>
                    <div className="text-xs text-muted-foreground truncate">
                      {item.name}
                    </div>
                  </div>

                  {/* Short % with heat color */}
                  <div className="text-right">
                    <ShortPercentageCell value={item.latestShortPosition ?? 0} />
                  </div>

                  {/* Change */}
                  <div className="text-right">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 text-sm font-medium tabular-nums",
                        change > 0 && "text-red-500 uplift:text-loss",
                        change < 0 && "text-green-500 uplift:text-gain",
                        change === 0 && "text-foreground/70 uplift:text-muted-foreground"
                      )}
                    >
                      {change > 0 ? (
                        <TrendingUp className="h-3 w-3" aria-hidden="true" />
                      ) : change < 0 ? (
                        <TrendingDown className="h-3 w-3" aria-hidden="true" />
                      ) : (
                        <Minus className="h-3 w-3" aria-hidden="true" />
                      )}
                      <span aria-label={`Change: ${change > 0 ? "increased" : change < 0 ? "decreased" : "unchanged"} ${formatChange(change)}`}>
                        {formatChange(change)}
                      </span>
                    </span>
                  </div>

                  {/* Sparkline */}
                  <div className="hidden md:block">
                    {item.sparkline.length > 0 && (
                      <MiniSparkline
                        id={item.productCode}
                        values={item.sparkline}
                        height={32}
                      />
                    )}
                  </div>

                  {/* Arrow */}
                  <div className="flex justify-end">
                    <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-foreground transition-colors" />
                  </div>
                </IntentPrefetchLink>
              );
            })}
          </div>
        </div>

        {filteredData.length === 0 && (
          <div className="text-center py-12 text-muted-foreground">
            No stocks found matching &quot;{searchQuery}&quot;
          </div>
        )}
      </section>

      {/* Loading overlay */}
      {isLoading && (
        <div className="fixed inset-0 bg-background/80 backdrop-blur-sm z-50 flex items-center justify-center animate-fade-in">
          <div className="flex flex-col items-center gap-4">
            <div className="h-8 w-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <p className="text-sm text-muted-foreground">Updating data...</p>
          </div>
        </div>
      )}
    </div>
  );
}

// Stat Card Component
function StatCard({
  label,
  value,
  icon,
  color,
  subtext,
}: {
  label: string;
  value: string;
  icon: React.ReactNode;
  color: "red" | "orange" | "yellow" | "green";
  subtext?: string;
}) {
  // Flat tinted surfaces, no decorative gradient. Hues stay on the
  // short-interest heat ramp used across the page.
  const colorClasses = {
    red: "bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-400 uplift:bg-card uplift:border-border uplift:text-card-foreground",
    orange: "bg-orange-500/10 border-orange-500/30 text-orange-600 dark:text-orange-400 uplift:bg-card uplift:border-border uplift:text-card-foreground",
    yellow: "bg-yellow-500/10 border-yellow-500/30 text-yellow-700 dark:text-yellow-400 uplift:bg-card uplift:border-border uplift:text-card-foreground",
    green: "bg-green-500/10 border-green-500/30 text-green-700 dark:text-green-400 uplift:bg-card uplift:border-border uplift:text-card-foreground",
  };

  return (
    <div
      className={cn(
        "rounded-lg border p-4 uplift:rounded-xl uplift:shadow-highlight",
        colorClasses[color]
      )}
    >
      <div className="flex items-center gap-2 text-xs text-muted-foreground mb-2">
        {icon}
        <span>{label}</span>
      </div>
      <div className="text-2xl font-bold tabular-nums uplift:font-mono uplift:font-semibold uplift:tracking-[-0.02em]">{value}</div>
      {subtext && (
        <div className="text-xs text-muted-foreground mt-1">{subtext}</div>
      )}
    </div>
  );
}

// Short Percentage Cell with heat color - WCAG AA compliant contrast
function ShortPercentageCell({ value }: { value: number }) {
  const getHeatColor = (pct: number) => {
    if (pct >= 20) return "bg-red-600 text-white border-red-700 uplift:bg-heat-4 uplift:text-heat-ink uplift:border-transparent";
    if (pct >= 15) return "bg-red-500 text-white border-red-600 uplift:bg-heat-3 uplift:text-foreground uplift:border-transparent";
    if (pct >= 10) return "bg-orange-500 text-white border-orange-600 uplift:bg-heat-2 uplift:text-foreground uplift:border-transparent";
    if (pct >= 5) return "bg-yellow-500 text-black border-yellow-600 uplift:bg-heat-1 uplift:text-foreground uplift:border-transparent";
    return "bg-muted text-foreground border-border";
  };

  return (
    <span
      className={cn(
        "inline-block px-2 py-1 rounded text-sm font-semibold tabular-nums border uplift:font-mono",
        getHeatColor(value)
      )}
    >
      {formatPercentage(value)}
    </span>
  );
}
