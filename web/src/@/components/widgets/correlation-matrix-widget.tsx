"use client";

import { useQuery } from "@tanstack/react-query";
import { type WidgetProps } from "~/@/types/dashboard";
import { Skeleton } from "~/@/components/ui/skeleton";
import { getCorrelationMatrix } from "@/lib/stock-data-service";
import { ParentSize } from "@/components/charts/parent-size";
import { scaleLinear } from "@visx/scale";
import { TileFailed } from "./tile-failed";

// Diverging correlation ramp on the warm chart palette (rust <-> avocado),
// not the off-brand red/blue default. Mid-point is the warm paper border.
const cool = scaleLinear<string>({
  domain: [-1, 0, 1],
  range: ["#D16A47", "#E5E1DC", "#87A96B"],
});

const strength = (value: number) => {
  const size = Math.abs(value);
  return size > 0.7 ? "Strong" : size > 0.4 ? "Moderate" : size > 0.2 ? "Weak" : "Very weak";
};

const DEFAULT_STOCKS = ["CBA", "BHP", "CSL", "WBC", "ANZ"];

export function CorrelationMatrixWidget({ config }: WidgetProps) {
  const stocks = (config.settings?.stocks as string[]) || DEFAULT_STOCKS;
  const period = (config.settings?.period as string) || "3m";
  
  const { data: correlationData, isFetching, refetch } = useQuery({
    queryKey: ["correlation-tile", stocks, period],
    queryFn: () => getCorrelationMatrix(stocks, period),
    enabled: stocks.length >= 2,
    // The service has tried four times itself.
    retry: false,
  });

  if (!correlationData && isFetching) {
    return (
      <div className="p-4">
        <Skeleton className="h-full w-full" />
      </div>
    );
  }

  if (stocks.length < 2) {
    return (
      <div className="h-full flex items-center justify-center text-muted-foreground">
        <div className="text-center">
          <p className="text-sm font-medium">Correlation Matrix</p>
          <p className="text-xs mt-2">Select at least 2 stocks to show correlations</p>
        </div>
      </div>
    );
  }

  if (!correlationData) return <TileFailed what="The correlations" onRetry={() => void refetch()} />;

  // Convert object to array format for visualization. A pair with no answer is no zero.
  const heatmapData: { x: string; y: string; value: number | null }[] = [];
  stocks.forEach((stock1) => {
    stocks.forEach((stock2) => {
      const correlation = correlationData[stock1]?.[stock2] ?? null;
      heatmapData.push({
        x: stock1,
        y: stock2,
        value: correlation,
      });
    });
  });

  return (
    <div className="h-full flex flex-col">
      <div className="p-4 pb-2">
        <h3 className="text-sm font-semibold">Correlation Matrix</h3>
        <p className="text-xs text-muted-foreground">Period: {period}</p>
        <p className="text-xs text-muted-foreground mt-1">
          Based on daily return correlations ({stocks.length} stocks)
        </p>
      </div>
      
      <div className="flex-1 p-4 pt-0">
        <ParentSize>
          {({ width, height }) => {
            const margin = { top: 20, right: 20, bottom: 40, left: 40 };
            // The first measure is 0 by 0, and a box of less than nothing is no box.
            const size = Math.max(0, Math.min(width - margin.left - margin.right, height - margin.top - margin.bottom));
            const cellSize = size / stocks.length;
            
            return (
              <svg width={width} height={height}>
                <g transform={`translate(${margin.left},${margin.top})`}>
                  {heatmapData.map((d, i) => {
                    const xIndex = stocks.indexOf(d.x);
                    const yIndex = stocks.indexOf(d.y);
                    
                    return (
                      <g key={`cell-${i}`}>
                        <rect
                          x={xIndex * cellSize}
                          y={yIndex * cellSize}
                          width={cellSize}
                          height={cellSize}
                          fill={d.value === null ? "var(--surface-2, #F1EFEA)" : cool(d.value)}
                          stroke="white"
                          strokeWidth={2}
                        />
                        <text
                          x={xIndex * cellSize + cellSize / 2}
                          y={yIndex * cellSize + cellSize / 2}
                          dy=".35em"
                          fontSize={Math.min(cellSize / 4, 14)}
                          textAnchor="middle"
                          fill={d.value !== null && Math.abs(d.value) > 0.5 ? "white" : "black"}
                          fontWeight="bold"
                        >
                          {d.value === null ? "–" : d.value.toFixed(2)}
                        </text>
                        {/* Add title for tooltip on hover */}
                        <title>
                          {d.value === null
                            ? `${d.x} vs ${d.y}: no figure`
                            : `${d.x} vs ${d.y}: ${d.value.toFixed(3)}\nCorrelation strength: ${strength(d.value)}`}
                        </title>
                      </g>
                    );
                  })}
                  
                  {/* X-axis labels */}
                  {stocks.map((stock, i) => (
                    <text
                      key={`x-label-${i}`}
                      x={i * cellSize + cellSize / 2}
                      y={size + 15}
                      fontSize={12}
                      textAnchor="middle"
                      fill="currentColor"
                    >
                      {stock}
                    </text>
                  ))}
                  
                  {/* Y-axis labels */}
                  {stocks.map((stock, i) => (
                    <text
                      key={`y-label-${i}`}
                      x={-10}
                      y={i * cellSize + cellSize / 2}
                      dy=".35em"
                      fontSize={12}
                      textAnchor="end"
                      fill="currentColor"
                    >
                      {stock}
                    </text>
                  ))}
                </g>
              </svg>
            );
          }}
        </ParentSize>
      </div>
      
      <div className="p-4 pt-0">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span className="flex items-center gap-2">
            <div className="w-4 h-4 rounded bg-[#D16A47]" />
            Strong Negative (-1)
          </span>
          <span className="flex items-center gap-2">
            <div className="w-4 h-4 rounded bg-[#E5E1DC]" />
            No Correlation (0)
          </span>
          <span className="flex items-center gap-2">
            <div className="w-4 h-4 rounded bg-[#87A96B]" />
            Strong Positive (+1)
          </span>
        </div>
      </div>
    </div>
  );
}