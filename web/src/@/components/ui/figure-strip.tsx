import Link from "next/link";
import type { ReactNode } from "react";

import { NotAvailable } from "~/@/components/ui/pending";
import { cn } from "~/@/lib/utils";

export interface FigureItem {
  /** What the figure is ("Most shorted"). */
  label: string;
  /** The figure, already formatted. `null` or `undefined` reads "n/a", never 0. */
  value: ReactNode;
  /** A unit set smaller after the figure. */
  unit?: string;
  /** A muted line under the figure: whose it is, over what window, or a `Delta`. */
  sub?: ReactNode;
  /** Something before the figure, such as a `StockLogo`. */
  lead?: ReactNode;
  /** Make the figure a link (to the stock, to the list it summarises). */
  href?: string;
}

export interface FigureStripProps {
  items: readonly FigureItem[];
  /** Names the strip for a screen reader. Default "Key figures". */
  label?: string;
  className?: string;
}

/**
 * One card holding a row of key figures split by hairlines. Each figure is at
 * least 168px wide, so the row wraps on a narrow screen and the hairlines
 * follow. A figure with `href` is a link that fills faintly under the pointer.
 *
 * The hairlines are each cell's own right and bottom border; the grid runs one
 * pixel past the card on those two sides and the card clips it, so the outer
 * edge never doubles and an unfilled last row stays the card's colour.
 */
export function FigureStrip({ items, label = "Key figures", className }: FigureStripProps) {
  return (
    <section
      aria-label={label}
      className={cn(
        "min-w-0 overflow-hidden rounded-xl border bg-card text-card-foreground shadow-highlight",
        className,
      )}
    >
      <div className="-mb-px -mr-px grid grid-cols-[repeat(auto-fit,minmax(168px,1fr))]">
        {items.map((item, i) => {
          const missing = item.value === null || item.value === undefined;
          const content = (
            <>
              <span className="text-label text-muted-foreground">{item.label}</span>
              <span className="flex min-w-0 items-center gap-2 font-mono text-[1.75rem] font-medium leading-8 tabular-nums">
                {item.lead ? <span className="inline-flex shrink-0">{item.lead}</span> : null}
                {missing ? (
                  <NotAvailable className="text-base" />
                ) : (
                  <span className="min-w-0">
                    {item.value}
                    {item.unit ? (
                      <span className="ml-0.5 text-base text-muted-foreground">{item.unit}</span>
                    ) : null}
                  </span>
                )}
              </span>
              {item.sub ? (
                <span className="text-label font-normal text-muted-foreground">{item.sub}</span>
              ) : null}
            </>
          );
          const cell = "flex min-w-0 flex-col gap-1.5 border-b border-r border-border px-[22px] py-[18px]";
          return item.href ? (
            <Link
              key={`${item.label}-${i}`}
              href={item.href}
              prefetch={false}
              className={cn(
                cell,
                "transition-colors duration-fast ease-out hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              )}
            >
              {content}
            </Link>
          ) : (
            <div key={`${item.label}-${i}`} className={cell}>
              {content}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export default FigureStrip;
