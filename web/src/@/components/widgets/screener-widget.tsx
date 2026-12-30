"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { type ScreenerSettings, type WidgetProps } from "@/types/dashboard";
import { ScreenerSortField, SortDirection } from "~/gen/shorts/v1alpha1/screener_pb";
import { screenStocks } from "~/app/actions/screenStocks";
import { cn } from "@/lib/utils";
import { TileFailed } from "./tile-failed";

function formatPercent(value: number): string {
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
}

export function ScreenerWidget({
  config,
  sizeVariant = "standard",
}: WidgetProps) {
  const router = useRouter();
  const wanted = Math.round(Number((config.settings as Partial<ScreenerSettings> | undefined)?.limit));
  const limit = sizeVariant === "compact" ? 5 : wanted > 0 ? Math.min(wanted, 50) : 10;
  const { data: stocks, isFetching, refetch } = useQuery({
    queryKey: ["screener-tile", limit],
    queryFn: async () => {
      const response = await screenStocks(
        undefined,
        ScreenerSortField.SHORT_PCT,
        SortDirection.DESC,
        limit,
        0,
      );
      if (!response) throw new Error("The screener gave no answer");
      return response.stocks;
    },
    // The action has tried again itself.
    retry: false,
  });

  if (!stocks && isFetching) {
    return (
      <div className="p-3 space-y-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-6 bg-muted animate-pulse rounded" />
        ))}
      </div>
    );
  }

  if (!stocks) return <TileFailed what="The screener" onRetry={() => void refetch()} />;

  return (
    <div className="h-full flex flex-col">
      <div className="flex-1 overflow-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b text-muted-foreground">
              <th className="text-left py-1.5 px-2 font-medium">Stock</th>
              <th className="text-right py-1.5 px-2 font-medium">Short %</th>
              <th className="text-right py-1.5 px-2 font-medium">4W Chg</th>
            </tr>
          </thead>
          <tbody>
            {stocks.map((stock) => (
              <tr
                key={stock.stockCode}
                className="border-b last:border-b-0 hover:bg-muted/50 cursor-pointer transition-colors"
                onClick={() => router.push(`/shorts/${stock.stockCode}`)}
              >
                <td className="py-1.5 px-2 font-medium">
                  {/* The row opens on a press too; the link is for the keyboard and a new tab. */}
                  <Link
                    href={`/shorts/${stock.stockCode}`}
                    prefetch={false}
                    onClick={(event) => event.stopPropagation()}
                  >
                    {stock.stockCode}
                  </Link>
                </td>
                <td className="py-1.5 px-2 text-right font-mono">
                  {stock.shortPct.toFixed(2)}%
                </td>
                <td
                  className={cn(
                    "py-1.5 px-2 text-right font-mono",
                    stock.shortPctChange4w > 0
                      ? "text-red-500"
                      : stock.shortPctChange4w < 0
                        ? "text-green-500"
                        : "",
                  )}
                >
                  {formatPercent(stock.shortPctChange4w)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="border-t p-2">
        <Link
          href="/screener"
          className="flex items-center justify-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          Open full screener <ArrowRight className="h-3 w-3" />
        </Link>
      </div>
    </div>
  );
}
