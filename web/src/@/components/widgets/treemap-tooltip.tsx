"use client";

import { useEffect, useState } from "react";
import { Skeleton } from "~/@/components/ui/skeleton";
import { PriceSparkline, type PriceSparklineData } from "~/@/components/ui/price-sparkline";
import Image from "next/image";
import {
  type SerializedStockDetails,
  type SerializedTimeSeriesData,
  getTooltipDataClient,
} from "~/app/actions/client/getTooltipData";
import { getSectorImagePath } from "~/@/lib/sector-images";
import { safeExternalHref } from "~/@/lib/safe-external-href";
import { directionOf, formatSigned, type Direction } from "~/@/lib/format-figures";
import { NotAvailable } from "~/@/components/ui/pending";
import { useUiVariant } from "~/@/hooks/use-ui-variant";

/**
 * How an industry treemap colours a tile in the UI uplift. "level" is the short
 * position itself (the coral heat ramp: more shorted is hotter); "change" is a
 * change in it (the change ramp, by the direction rule: short interest rising
 * reads loss, falling reads gain). Green and red never encode a level. The
 * classic site keeps its green-to-red scale over the level.
 */
export type TreemapColourMode = "level" | "change";

/** The level ramp's steps, in per cent short (the design's): under 2, 4, 7, 10, then the top. */
export const TREEMAP_LEVEL_STEPS = [2, 4, 7, 10] as const;
/**
 * The change ramp's steps, as a relative change in per cent (what the API's
 * percentage mode serves): under 2.5% is flat, then 10% and 30%. The design's
 * steps are 0.25, 1 and 3 percentage points; at a typical 3% to 10% short
 * position a relative change about ten times the size says the same.
 */
export const TREEMAP_CHANGE_STEPS = [2.5, 10, 30] as const;

const HEAT_FILL = ["fill-heat-0", "fill-heat-1", "fill-heat-2", "fill-heat-3", "fill-heat-4"] as const;
const LOSS_FILL = ["fill-tm-loss-1", "fill-tm-loss-2", "fill-tm-loss-3"] as const;
const GAIN_FILL = ["fill-tm-gain-1", "fill-tm-gain-2", "fill-tm-gain-3"] as const;

/**
 * A tile's fill and the ink for its label in the uplift, as classes (both
 * themes come from the tokens). The strongest step of each ramp takes the
 * ramp's own ink.
 */
export function treemapTileTone(
  value: number,
  mode: TreemapColourMode,
): { fill: string; ink: string } {
  if (mode === "level") {
    let step = TREEMAP_LEVEL_STEPS.findIndex((edge) => value < edge);
    if (step < 0) step = HEAT_FILL.length - 1;
    return {
      fill: HEAT_FILL[step]!,
      ink: step === HEAT_FILL.length - 1 ? "fill-heat-ink" : "fill-foreground",
    };
  }
  const size = Math.abs(value);
  if (size < TREEMAP_CHANGE_STEPS[0]) {
    return { fill: "fill-tm-flat", ink: "fill-foreground" };
  }
  const k = size < TREEMAP_CHANGE_STEPS[1] ? 0 : size < TREEMAP_CHANGE_STEPS[2] ? 1 : 2;
  return {
    fill: (value > 0 ? LOSS_FILL : GAIN_FILL)[k],
    ink: k === 2 ? "fill-tm-ink" : "fill-foreground",
  };
}

/** The uplift's 30-day change ink, by the direction rule for short interest. */
const CHANGE_INK: Record<Direction, string> = {
  up: "text-loss",
  down: "text-gain",
  flat: "text-muted-foreground",
};
const CHANGE_GLYPH: Record<Direction, string> = { up: "▲", down: "▼", flat: "\u2013" };

interface TreemapTooltipProps {
  productCode: string;
  shortPosition: number;
  industry: string;
  x: number;
  y: number;
  containerWidth: number;
  containerHeight: number;
  containerX: number;
  containerY: number;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
}

export function TreemapTooltip({
  productCode,
  shortPosition,
  industry,
  x,
  y,
  onMouseEnter,
  onMouseLeave,
}: TreemapTooltipProps) {
  const [stockDetails, setStockDetails] = useState<SerializedStockDetails | null>(null);
  const [timeSeriesData, setTimeSeriesData] = useState<SerializedTimeSeriesData | null>(null);
  const [loading, setLoading] = useState(true);
  const [imageError, setImageError] = useState(false);

  // Calculate position on every render since mouse position changes
  // We don't lock it anymore - this allows it to update as the mouse moves

  useEffect(() => {
    let isMounted = true;

    const fetchData = async () => {
      setLoading(true);

      // Fetch cached tooltip data through the Cloudflare edge-read facade.
      const data = await getTooltipDataClient(productCode);

      if (isMounted) {
        setStockDetails(data.stockDetails);
        setTimeSeriesData(data.timeSeriesData);
        setLoading(false);
      }
    };

    void fetchData();

    return () => {
      isMounted = false;
    };
  }, [productCode]);

  // Convert time series data to sparkline format
  const sparklineData: PriceSparklineData[] =
    timeSeriesData?.points.map((point) => {
      // Serialized timestamp is an ISO string
      const date = point.timestamp ? new Date(point.timestamp) : new Date(0);
      return {
        date,
        value: point.shortPosition ?? 0,
      };
    }) ?? [];

  // Calculate change
  const change =
    sparklineData.length > 1
      ? sparklineData[sparklineData.length - 1]!.value - sparklineData[0]!.value
      : 0;
  const isPositive = change >= 0;
  // The UI uplift's reading of the same change: none without two points, and a
  // direction from the figure as printed (two decimals).
  const uplift = useUiVariant() === "uplift";
  const direction: Direction | null =
    sparklineData.length > 1 ? directionOf(change, 2) : null;
  const websiteHref = safeExternalHref(stockDetails?.website);

  // Simple positioning: render near mouse, adjust if would go off-screen
  const TOOLTIP_WIDTH = 320;
  const TOOLTIP_HEIGHT = 400;
  const OFFSET = 15;

  const viewportWidth = window.innerWidth;
  const viewportHeight = window.innerHeight;

  // Start by positioning to the right and below the cursor
  let tooltipX = x + OFFSET;
  let tooltipY = y + OFFSET;

  // If tooltip would go off the right edge, position it to the left of cursor
  if (tooltipX + TOOLTIP_WIDTH > viewportWidth - 10) {
    tooltipX = x - TOOLTIP_WIDTH - OFFSET;
  }

  // If tooltip would go off the bottom edge, position it above cursor
  if (tooltipY + TOOLTIP_HEIGHT > viewportHeight - 10) {
    tooltipY = y - TOOLTIP_HEIGHT - OFFSET;
  }

  // Clamp to viewport to ensure it's always visible
  tooltipX = Math.max(
    10,
    Math.min(tooltipX, viewportWidth - TOOLTIP_WIDTH - 10),
  );
  tooltipY = Math.max(
    10,
    Math.min(tooltipY, viewportHeight - TOOLTIP_HEIGHT - 10),
  );

  return (
    <div
      role="tooltip"
      data-testid="treemap-tooltip"
      className="fixed z-50 pointer-events-auto"
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{
        left: tooltipX,
        top: tooltipY,
      }}
    >
      <div
        className={
          uplift
            ? "pointer-events-auto w-[320px] rounded-xl border border-border-strong bg-popover p-4 text-popover-foreground shadow-pop"
            : "bg-popover border border-border rounded-lg shadow-xl p-4 w-[320px] pointer-events-auto"
        }
      >
        {loading ? (
          // Loading skeleton
          <div className="space-y-3">
            <div className="flex items-start gap-3">
              <Skeleton className="h-12 w-12 rounded-md flex-shrink-0" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-24" />
                <Skeleton className="h-3 w-32" />
              </div>
            </div>
            <div className="space-y-2">
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-3/4" />
            </div>
            <Skeleton className="h-16 w-full" />
          </div>
        ) : (
          // Loaded content
          <div className="space-y-3">
            {/* Header with logo and basic info */}
            <div className="flex items-start gap-3">
              {(() => {
                // Validate logo URL - only use if it's from an allowed domain
                const isValidLogoUrl = (url: string | undefined): boolean => {
                  if (!url) return false;
                  try {
                    const parsedUrl = new URL(url);
                    const allowedHosts = [
                      "storage.googleapis.com",
                      "lh3.googleusercontent.com",
                      "shorted.com.au",
                    ];
                    return allowedHosts.some(
                      (host) =>
                        parsedUrl.hostname === host ||
                        parsedUrl.hostname.endsWith(`.${host}`),
                    );
                  } catch {
                    return false;
                  }
                };
                const logoUrl =
                  stockDetails?.logoIconGcsUrl ?? stockDetails?.gcsUrl;
                const validLogoUrl = isValidLogoUrl(logoUrl);

                return validLogoUrl && !imageError && logoUrl ? (
                  <div className="relative h-12 w-12 flex-shrink-0 rounded-md overflow-hidden bg-muted uplift:bg-sunken">
                    {/* Fixed width/height, not fill + sizes: a 1x/2x srcset
                        (48w, 96w) instead of all 16 configured widths. */}
                    <Image
                      src={logoUrl}
                      alt={`${stockDetails?.companyName ?? productCode} logo`}
                      width={48}
                      height={48}
                      className="h-full w-full object-contain"
                      loading="lazy"
                      onError={() => setImageError(true)}
                    />
                  </div>
                ) : (
                  <div className="h-12 w-12 flex-shrink-0 rounded-md bg-muted flex items-center justify-center uplift:bg-sunken">
                    <span className="text-lg font-semibold text-muted-foreground uplift:font-mono">
                      {productCode.slice(0, 2)}
                    </span>
                  </div>
                );
              })()}

              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="font-semibold text-sm truncate uplift:font-mono">
                    {productCode}
                  </h3>
                  {!uplift ? (
                    <span
                      className={`text-xs px-2 py-0.5 rounded ${
                        isPositive
                          ? "bg-red-500/10 text-red-500"
                          : "bg-green-500/10 text-green-500"
                      }`}
                    >
                      {isPositive ? "↑" : "↓"} {Math.abs(change).toFixed(2)}%
                    </span>
                  ) : direction !== null ? (
                    <span
                      data-sentiment={direction === "up" ? "loss" : direction === "down" ? "gain" : "flat"}
                      title="Change in short interest over the window, in percentage points"
                      className={`whitespace-nowrap font-mono text-xs tabular-nums ${CHANGE_INK[direction]}`}
                    >
                      <span aria-hidden="true">{CHANGE_GLYPH[direction]}</span>{" "}
                      {formatSigned(change, 2)} pp
                    </span>
                  ) : (
                    <NotAvailable reason="Fewer than two days of short positions on record" />
                  )}
                </div>
                <p className="text-xs text-muted-foreground truncate">
                  {stockDetails?.companyName ?? "Loading..."}
                </p>
              </div>
            </div>

            {/* Metrics */}
            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <p className="text-muted-foreground">{uplift ? "Short position" : "Short Position"}</p>
                <p className="font-semibold uplift:font-mono uplift:tabular-nums">{shortPosition.toFixed(2)}%</p>
              </div>
              <div>
                <p className="text-muted-foreground">Industry</p>
                <p className="font-semibold truncate flex items-center gap-1" title={industry}>
                  <Image
                    src={getSectorImagePath(industry)}
                    alt=""
                    width={14}
                    height={14}
                    className="rounded-sm flex-shrink-0"
                  />
                  {industry}
                </p>
              </div>
              {stockDetails?.financialStatements?.info?.marketCap && (
                <>
                  <div>
                    <p className="text-muted-foreground">{uplift ? "Market cap" : "Market Cap"}</p>
                    <p className="font-semibold uplift:font-mono uplift:tabular-nums">
                      {stockDetails.financialStatements.info.marketCap >= 1e9
                        ? `$${(stockDetails.financialStatements.info.marketCap / 1e9).toFixed(2)}B`
                        : stockDetails.financialStatements.info.marketCap >= 1e6
                          ? `$${(stockDetails.financialStatements.info.marketCap / 1e6).toFixed(2)}M`
                          : `$${stockDetails.financialStatements.info.marketCap.toFixed(2)}`}
                    </p>
                  </div>
                  {stockDetails.financialStatements.info.peRatio && (
                    <div>
                      <p className="text-muted-foreground">{uplift ? "P/E ratio" : "P/E Ratio"}</p>
                      <p className="font-semibold uplift:font-mono uplift:tabular-nums">
                        {stockDetails.financialStatements.info.peRatio.toFixed(
                          2,
                        )}
                      </p>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Summary */}
            {stockDetails?.summary && (
              <div className="text-xs text-muted-foreground line-clamp-2">
                {stockDetails.summary}
              </div>
            )}

            {/* Website: a link only when it is an http(s) URL, else text */}
            {stockDetails?.website &&
              (websiteHref ? (
                <a
                  href={websiteHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs text-primary hover:underline pointer-events-auto"
                >
                  {stockDetails.website}
                </a>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {stockDetails.website}
                </p>
              ))}

            {/* Sparkline chart */}
            {sparklineData.length > 1 && (
              <div
                className="pt-2 border-t border-border"
                data-testid="treemap-tooltip-sparkline"
              >
                <p className="text-xs text-muted-foreground mb-2">
                  {uplift ? "30-day trend" : "30 Day Trend"}
                </p>
                {uplift ? (
                  // Short interest: falling reads gain, rising loss.
                  <PriceSparkline
                    data={sparklineData}
                    width={288}
                    height={60}
                    isPositive={direction !== "up"}
                    tone={direction === "up" ? "loss" : direction === "down" ? "gain" : "flat"}
                    showArea={true}
                    strokeWidth={2}
                    gradientId={`tooltip-sparkline-${productCode}`}
                    formatValue={(v) => `${v.toFixed(2)}%`}
                  />
                ) : (
                  <PriceSparkline
                    data={sparklineData}
                    width={288}
                    height={60}
                    isPositive={!isPositive}
                    showArea={true}
                    strokeWidth={2}
                    gradientId={`tooltip-sparkline-${productCode}`}
                  />
                )}
              </div>
            )}

            {/* Last Updated */}
            {sparklineData.length > 0 && (
              <div className="pt-2 border-t border-border">
                <p className="text-xs text-muted-foreground">
                  Last updated:{" "}
                  {new Date(
                    sparklineData[sparklineData.length - 1]!.date,
                  ).toLocaleDateString("en-AU", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                  })}
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
