"use client";

import { useState, useCallback, useMemo, useRef } from "react";
import { type WidgetProps } from "~/@/types/dashboard";
import { Card } from "~/@/components/ui/card";
import { Skeleton } from "~/@/components/ui/skeleton";
import { Badge } from "~/@/components/ui/badge";
import { Button } from "~/@/components/ui/button";
import { ScrollArea } from "~/@/components/ui/scroll-area";
import {
  TrendingUp,
  TrendingDown,
  Plus,
  X,
  ChartColumn,
} from "lucide-react";
import { ParentSize } from "@/components/charts/parent-size";
import Link from "next/link";
import { Sparkline, type SparklineData } from "~/@/components/ui/sparkline";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "~/@/components/ui/select";
import { cn } from "~/@/lib/utils";
import { StockFinder } from "~/@/components/dashboard/stock-finder";
import { useWatchlistData } from "~/@/hooks/use-stock-queries";
import { useWidgetVisibility } from "~/@/hooks/use-widget-visibility";
import { TilePartFailed } from "./tile-failed";

// Default watchlist
const DEFAULT_WATCHLIST = ["CBA", "BHP", "CSL", "WBC", "ANZ"];

// Time interval options
const TIME_INTERVALS = [
  { value: "1d", label: "1D" },
  { value: "1w", label: "1W" },
  { value: "1m", label: "1M" },
  { value: "3m", label: "3M" },
  { value: "1y", label: "1Y" },
] as const;

export function MarketWatchlistWidget({
  config,
  onSettingsChange,
}: WidgetProps) {
  const [timeInterval, setTimeInterval] = useState<typeof TIME_INTERVALS[number]["value"]>("1m");

  const [showSearch, setShowSearch] = useState(false);
  const finder = useRef<HTMLDivElement>(null);

  // Visibility-based lazy loading
  const { ref, hasBeenVisible } = useWidgetVisibility();

  // Get watchlist from config or use default
  const watchlist = useMemo(() => {
    const configWatchlist = config.settings?.stocks as string[] | undefined;
    return configWatchlist && configWatchlist.length > 0
      ? configWatchlist
      : DEFAULT_WATCHLIST;
  }, [config.settings?.stocks]);

  // Use TanStack Query for data fetching - only when visible
  const { quotes, historicalData, shortPositions, isLoading, isError, refetchFailed } = useWatchlistData(
    hasBeenVisible ? watchlist : [],
    timeInterval
  );

  // Update watchlist in settings
  const updateWatchlist = useCallback(
    (newWatchlist: string[]) => {
      if (onSettingsChange) {
        onSettingsChange({
          ...config.settings,
          stocks: newWatchlist,
        });
      }
    },
    [onSettingsChange, config.settings]
  );

  // Add stock to watchlist
  const addStock = useCallback(
    (symbol: string) => {
      updateWatchlist([...watchlist, symbol]);
      setShowSearch(false);
    },
    [watchlist, updateWatchlist]
  );

  // Remove stock from watchlist
  const removeStock = useCallback(
    (symbol: string) => {
      updateWatchlist(watchlist.filter((s) => s !== symbol));
    },
    [watchlist, updateWatchlist]
  );

  const formatPrice = (price: number) => {
    return new Intl.NumberFormat("en-AU", {
      style: "currency",
      currency: "AUD",
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(price);
  };

  const formatPercent = (value: number | undefined | null) => {
    if (value === undefined || value === null) {
      return "—";
    }
    const sign = value >= 0 ? "+" : "";
    return `${sign}${value.toFixed(2)}%`;
  };

  const getShortIntensity = (percentage: number): string => {
    if (percentage >= 15) return "text-red-600 font-semibold";
    if (percentage >= 10) return "text-orange-500 font-medium";
    if (percentage >= 5) return "text-yellow-600";
    return "text-muted-foreground";
  };

  // Loading state
  if (isLoading && watchlist.length > 0 && hasBeenVisible) {
    return (
      <div ref={ref} className="p-4 space-y-3">
        {Array.from({ length: Math.min(watchlist.length, 5) }).map((_, i) => (
          <div key={i} className="flex items-center gap-4">
            <Skeleton className="h-12 w-16" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-3 w-16" />
            </div>
            <Skeleton className="h-10 w-24" />
          </div>
        ))}
      </div>
    );
  }

  // Not yet visible - show placeholder
  if (!hasBeenVisible) {
    return (
      <div ref={ref} className="p-4 space-y-3">
        <div className="flex items-center justify-between mb-2">
          <Skeleton className="h-5 w-32" />
          <Skeleton className="h-7 w-20" />
        </div>
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="flex items-center gap-4">
            <Skeleton className="h-12 w-16" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-3 w-16" />
            </div>
            <Skeleton className="h-10 w-24" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div ref={ref} className="flex flex-col h-full">
      {/* Header */}
      <div className="p-3 pb-2 border-b">
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-semibold">Market Watchlist</h3>
          <div className="flex items-center gap-2">
            <Select value={timeInterval} onValueChange={(v) => setTimeInterval(v as typeof TIME_INTERVALS[number]["value"])}>
              <SelectTrigger className="h-7 w-14 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TIME_INTERVALS.map((interval) => (
                  <SelectItem
                    key={interval.value}
                    value={interval.value}
                    className="text-xs"
                  >
                    {interval.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="sm"
              variant="ghost"
              className="h-7 w-7 p-0"
              onClick={() => {
                setShowSearch(!showSearch);
                setTimeout(() => finder.current?.querySelector("input")?.focus(), 0);
              }}
            >
              <Plus className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Stock Search with Autocomplete */}
        {showSearch && (
          <div ref={finder}>
            <StockFinder
              taken={watchlist}
              onAdd={addStock}
              onClose={() => setShowSearch(false)}
              className="h-8 text-sm"
            />
          </div>
        )}
      </div>

      {isError && <TilePartFailed what="Some prices" onRetry={() => void refetchFailed()} />}

      {/* Stock List with Sparklines */}
      <ScrollArea className="flex-1">
        <div className="p-3 space-y-2">
          {watchlist.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <ChartColumn className="h-10 w-10 mx-auto mb-3 opacity-50" />
              <p className="text-sm font-medium">No stocks in watchlist</p>
              <p className="text-xs mt-1">
                Click + to search and add stocks
              </p>
            </div>
          ) : (
            watchlist.map((symbol) => {
              const quote = quotes.get(symbol);
              const shortData = shortPositions.get(symbol);
              const historicalPrices = historicalData.get(symbol) ?? [];
              const sparklineData: SparklineData[] = historicalPrices.map(
                (d) => ({
                  date: new Date(d.date),
                  value: d.close,
                })
              );
              const isPositive = quote?.change !== undefined ? quote.change >= 0 : true;

              return (
                <Card
                  key={symbol}
                  className="p-2 hover:shadow-sm transition-shadow"
                >
                  <div className="flex items-center gap-3">
                    {/* Stock Info */}
                    <Link
                      href={`/shorts/${symbol}`}
                      className="flex-shrink-0 min-w-[80px]"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-sm">{symbol}</span>
                        {quote?.changePercent !== undefined && (
                          <Badge
                            variant={(quote.change ?? 0) >= 0 ? "default" : "destructive"}
                            className="text-[10px] h-4 px-1"
                          >
                            {(quote.change ?? 0) >= 0 ? (
                              <TrendingUp className="h-2.5 w-2.5 mr-0.5" />
                            ) : (
                              <TrendingDown className="h-2.5 w-2.5 mr-0.5" />
                            )}
                            {formatPercent(quote.changePercent)}
                          </Badge>
                        )}
                      </div>
                      {quote && (
                        <p className="text-xs font-medium mt-0.5">
                          {formatPrice(quote.price)}
                        </p>
                      )}
                      {shortData && (
                        <p
                          className={cn(
                            "text-[10px]",
                            getShortIntensity(shortData.percentageShorted)
                          )}
                        >
                          {shortData.percentageShorted.toFixed(2)}% shorted
                        </p>
                      )}
                    </Link>

                    {/* Sparkline */}
                    <div className="flex-1 min-w-0 h-[70px]">
                      {sparklineData.length > 0 && quote ? (
                        <ParentSize>
                          {({ width, height }) => (
                            <Sparkline
                              data={sparklineData}
                              width={Math.max(width, 60)}
                              height={Math.max(height, 60)}
                              isPositive={isPositive}
                              showArea={true}
                              strokeWidth={1.5}
                              gradientId={`market-watchlist-${symbol}`}
                              showMinMax={true}
                            />
                          )}
                        </ParentSize>
                      ) : (
                        <p className="flex h-full items-center text-xs text-muted-foreground">
                          {quote ? "No chart" : "No price"}
                        </p>
                      )}
                    </div>

                    {/* Remove button */}
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-6 w-6 p-0 flex-shrink-0 opacity-50 hover:opacity-100"
                      onClick={() => removeStock(symbol)}
                    >
                      <X className="h-3 w-3" />
                    </Button>
                  </div>
                </Card>
              );
            })
          )}
        </div>
      </ScrollArea>
    </div>
  );
}
