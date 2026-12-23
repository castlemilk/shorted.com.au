import Link from "next/link";
import { TrendingDown, ChevronRight } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/@/components/ui/card";
import { Badge } from "~/@/components/ui/badge";
import { StockLogo } from "~/@/components/reports/stock-logo";
import { isPlaceholderIndustrySlug } from "~/@/lib/industry-placeholder";
import { cn } from "~/@/lib/utils";

export interface RelatedStock {
  code: string;
  name: string;
  shortPercent: number;
  industry: string;
  /** A logo the bucket is known to hold; absent draws the letter avatar. */
  logoUrl?: string;
}

interface RelatedStocksProps {
  stocks: RelatedStock[];
  currentStock?: string;
  industrySlug?: string | null;
  title?: string;
  description?: string;
  className?: string;
}

/**
 * Component to display related stocks by industry for internal linking.
 * Improves SEO by creating contextual links between stock pages.
 */
export function RelatedStocks({
  stocks,
  currentStock,
  industrySlug,
  title = "Related Stocks",
  description = "Other stocks in the same industry",
  className,
}: RelatedStocksProps) {
  // Filter out the current stock and take top 5
  const relatedStocks = stocks
    .filter((s) => s.code !== currentStock)
    .slice(0, 5);

  if (relatedStocks.length === 0) {
    return null;
  }

  return (
    <Card className={cn("", className)}>
      <CardHeader className="pb-3">
        <CardTitle className="text-lg flex items-center gap-2">
          <TrendingDown className="h-5 w-5 text-red-500 uplift:text-primary" />
          {title}
        </CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="space-y-3">
          {relatedStocks.map((stock) => (
            <Link
              key={stock.code}
              href={`/shorts/${stock.code}`}
              className="flex items-center gap-3 p-3 rounded-lg border border-border/60 hover:border-primary/50 hover:bg-muted/50 transition-colors duration-200 ease-out group"
            >
              <StockLogo code={stock.code} logoUrl={stock.logoUrl} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-semibold group-hover:text-primary transition-colors">
                    {stock.code}
                  </span>
                  <ShortBadge percent={stock.shortPercent} />
                </div>
                {/* The industry feed has no names and sends the code as one:
                    a second line repeating the code says nothing. */}
                {stock.name && stock.name !== stock.code ? (
                  <div className="text-xs text-muted-foreground truncate mt-0.5">
                    {stock.name}
                  </div>
                ) : null}
              </div>
              <ChevronRight className="h-4 w-4 text-muted-foreground group-hover:text-primary transition-colors flex-shrink-0" />
            </Link>
          ))}
        </div>

        {/* SSR canonical peer comparison links so crawlers discover /compare/[pair] directly from stock pages. */}
        {currentStock && relatedStocks.length > 0 && (
          <div className="mt-4 border-t border-border/60 pt-3">
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground mb-2">
              Compare {currentStock.toUpperCase()} vs peers
            </p>
            <div className="flex flex-wrap gap-1.5">
              {relatedStocks.slice(0, 4).map((peer) => {
                const a = currentStock.toUpperCase();
                const b = peer.code.toUpperCase();
                const [lo, hi] = a < b ? [a, b] : [b, a];
                return (
                  <Link
                    key={`cmp-${peer.code}`}
                    href={`/compare/${lo}-vs-${hi}`}
                    prefetch={false}
                    className="inline-flex items-center rounded border border-border/70 bg-background px-2 py-1 font-mono text-[11px] text-muted-foreground hover:border-primary/50 hover:text-primary transition-colors"
                  >
                    {lo} vs {hi}
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {/* Never to a placeholder's page: /industry/not-applic was a 200 shell
            Google crawled from here (lib/industry-placeholder.ts). */}
        {stocks.length > 5 && !isPlaceholderIndustrySlug(industrySlug) && (
          <Link
            href={`/industry/${industrySlug}`}
            className="mt-4 text-sm text-primary hover:underline flex items-center gap-1"
          >
            View all stocks in this industry
            <ChevronRight className="h-3 w-3" />
          </Link>
        )}
      </CardContent>
    </Card>
  );
}

function ShortBadge({ percent }: { percent: number }) {
  const getVariant = (pct: number) => {
    if (pct >= 15) return "destructive";
    if (pct >= 10) return "default";
    return "secondary";
  };

  return (
    <Badge variant={getVariant(percent)} className="text-xs">
      {percent.toFixed(1)}%
    </Badge>
  );
}

