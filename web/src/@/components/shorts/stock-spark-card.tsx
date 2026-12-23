import Link from "next/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";
import { formatDay, formatPercent } from "@/lib/format-figures";
import type { ShortRow } from "@/lib/shorts/rows";
import { stockTabHref } from "@/lib/stocks/stock-tabs";
import { ticker } from "@/lib/uplift/typography";
import { Delta } from "@/components/ui/delta";
import { Pending } from "@/components/ui/pending";
import { Sparkline } from "@/components/ui/sparkline";
import { StockLogo } from "@/components/ui/stock-logo";

export interface StockSparkCardProps {
  row: ShortRow;
  /** A line under the trend ("Up 4.7 pp since the September raise"). */
  caption?: ReactNode;
  /** Rings on the trend's low and high. */
  markers?: boolean;
  /** The window the change is over, written after it ("3M"). */
  changeWindow?: string;
  className?: string;
}

/**
 * One stock at a glance, as a link to its page: logo, code and name, the short
 * interest with the date it is from, the change (coloured by the short rule,
 * or n/a with its note, when the trend is drawn muted) and a trend line that
 * scales to the card's width.
 * Server-rendered, no client code. The link's name is its content read in
 * order (code, name, change, figure, date, trend, caption), so a caption is
 * read too.
 */
export function StockSparkCard({
  row,
  caption,
  markers = false,
  changeWindow,
  className,
}: StockSparkCardProps) {
  return (
    <Link
      href={stockTabHref(row.code, "overview")}
      prefetch={false}
      className={cn(
        "flex min-w-0 flex-col gap-2.5 rounded-xl border border-border bg-card p-4 text-foreground shadow-highlight transition-colors duration-fast ease-out hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none",
        className,
      )}
    >
      <span className="flex min-w-0 items-center gap-2.5">
        <StockLogo code={row.code} src={row.logoSrc} size={32} />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className={ticker}>{row.code}</span>
          <span className="truncate text-xs text-muted-foreground">
            {row.name}
          </span>
        </span>
        <Delta
          value={row.change}
          reason={row.changeNote}
          window={changeWindow}
          className="shrink-0"
        />
      </span>
      <span className="flex items-baseline gap-1.5">
        <span className="font-mono text-[26px] font-semibold leading-8 tracking-[-0.01em] tabular-nums">
          {formatPercent(row.si)}
        </span>
        <span className="text-xs text-muted-foreground">
          short, <time dateTime={row.date}>{formatDay(row.date)}</time>
        </span>
      </span>
      {row.series ? (
        <Sparkline
          data={row.series}
          tone={row.change === null ? "muted" : "trend"}
          width={260}
          height={56}
          markers={markers}
          label={`${row.code} short interest trend`}
          className="h-auto w-full"
        />
      ) : (
        <Pending
          width="100%"
          label="Trend not loaded"
          className="block aspect-[65/14] h-auto rounded-md"
        />
      )}
      {caption ? (
        <span className="text-xs text-muted-foreground">{caption}</span>
      ) : null}
    </Link>
  );
}
