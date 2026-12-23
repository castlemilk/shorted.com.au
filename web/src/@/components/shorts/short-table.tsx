import Link from "next/link";
import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";
import { formatDay, formatDayYear, formatPercent } from "@/lib/format-figures";
import { industryLabel } from "@/lib/industry-placeholder";
import type { ShortRow } from "@/lib/shorts/rows";
import { stockTabHref } from "@/lib/stocks/stock-tabs";
import { eyebrow, ticker } from "@/lib/uplift/typography";
import { Delta } from "@/components/ui/delta";
import { NotAvailable, Pending } from "@/components/ui/pending";
import { Sparkline } from "@/components/ui/sparkline";
import { StockLogo } from "@/components/ui/stock-logo";
import { AsAtNote, SiMeter, newestDate } from "./short-list-rows";

export type ShortTableColumn =
  | "rank"
  | "stock"
  | "industry"
  | "si"
  | "change"
  | "trend"
  | "date";

export interface ShortTableProps {
  rows: readonly ShortRow[];
  /** The columns, in order. Default rank, stock, industry, short %, change, trend. */
  columns?: readonly ShortTableColumn[];
  /** The table's caption, shown under it ("Source: ASIC, 11 Dec 2026"). Without one a hidden caption names the table. */
  caption?: string;
  /** The change column's head, e.g. "3-month change". Default "Change". */
  changeLabel?: string;
  density?: "default" | "compact";
  /** The rank of the first row. Default 1. */
  startRank?: number;
  /** The short interest, in percent, that fills the meter. Default 20. */
  barMax?: number;
  /** Trend sparkline width. Default 96. */
  sparkWidth?: number;
  /** Trend sparkline height. Default 28. */
  sparkHeight?: number;
  /** The column the rows are ordered by, marked with aria-sort. Default "si"; null for none. */
  sortBy?: ShortTableColumn | null;
  /** Default "descending". */
  sortDirection?: "ascending" | "descending";
  className?: string;
}

const HEAD: Record<ShortTableColumn, string> = {
  rank: "#",
  stock: "Stock",
  industry: "Industry",
  si: "Short %",
  change: "Change",
  trend: "Trend",
  date: "As at",
};

const NUMERIC = new Set<ShortTableColumn>(["rank", "si", "change", "trend"]);

const DEFAULT_COLUMNS: readonly ShortTableColumn[] = [
  "rank",
  "stock",
  "industry",
  "si",
  "change",
  "trend",
];

/**
 * Ranked short positions as a real table: a caption, column heads with scope,
 * aria-sort on the column the rows are ordered by, and the stock cell as a row
 * head that links to the stock. Server-rendered, no client code.
 *
 * Nothing is invented: a missing change is n/a with the row's note (and its
 * trend is drawn muted, claiming no direction), a trend
 * that was not loaded is a placeholder, and a figure older than the newest
 * among the rows carries its own date (in the date column when asked for,
 * otherwise under the figure).
 */
export function ShortTable({
  rows,
  columns = DEFAULT_COLUMNS,
  caption,
  changeLabel,
  density = "default",
  startRank = 1,
  barMax = 20,
  sparkWidth = 96,
  sparkHeight = 28,
  sortBy = "si",
  sortDirection = "descending",
  className,
}: ShortTableProps) {
  const newest = newestDate(rows);
  const hasDateColumn = columns.includes("date");
  const compact = density === "compact";
  // The table reads its OWN width (a container query), not the viewport's, so
  // it fits the column it is placed in. Under 440px (a phone, a narrow card)
  // the gutters tighten, the logo and the name step back (the name stays for
  // a screen reader), the meter goes and the trend draws at 64px.
  const padX = compact
    ? "px-2.5 [@container(min-width:440px)]:px-3 [@container(min-width:520px)]:px-4"
    : "px-2.5 [@container(min-width:440px)]:px-3 [@container(min-width:520px)]:px-5";
  const pad = cn(padX, compact ? "py-2.5" : "py-3.5");
  /** The trend's box: its width from 440px, and its shape at every width. */
  const sparkBox = {
    "--spark-w": `${sparkWidth}px`,
    aspectRatio: `${sparkWidth} / ${sparkHeight}`,
  } as CSSProperties;

  const cell = (column: ShortTableColumn, row: ShortRow, index: number) => {
    const numeric = NUMERIC.has(column) ? "text-right" : "text-left";
    const base = cn(pad, numeric, "align-middle");
    switch (column) {
      case "rank":
        return (
          <td
            key={column}
            className={cn(
              base,
              "w-10 font-mono text-xs tabular-nums text-muted-foreground",
            )}
          >
            {startRank + index}
          </td>
        );
      case "stock":
        return (
          <th key={column} scope="row" className={cn(base, "font-medium")}>
            <Link
              href={stockTabHref(row.code, "overview")}
              prefetch={false}
              className="-m-1 flex min-w-0 items-center gap-2.5 rounded-md p-1 text-foreground hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <StockLogo
                code={row.code}
                src={row.logoSrc}
                size={compact ? 24 : 28}
                className="hidden [@container(min-width:440px)]:inline-flex"
              />
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className={ticker}>{row.code}</span>
                <span className="sr-only [@container(min-width:440px)]:hidden">
                  {row.name}
                </span>
                <span className="hidden max-w-[9rem] truncate text-xs font-normal text-muted-foreground [@container(min-width:440px)]:block [@container(min-width:640px)]:max-w-[11rem] [@container(min-width:880px)]:max-w-[16rem]">
                  {row.name}
                </span>
              </span>
            </Link>
          </th>
        );
      case "industry":
        return (
          <td
            key={column}
            className={cn(
              base,
              "whitespace-nowrap text-[13px] text-muted-foreground",
            )}
          >
            {industryLabel(row.industry) || (
              <NotAvailable reason="No industry on record" />
            )}
          </td>
        );
      case "si":
        return (
          <td key={column} className={base}>
            <span className="inline-flex items-center justify-end gap-2.5">
              <SiMeter
                si={row.si}
                barMax={barMax}
                className="hidden h-1.5 w-12 [@container(min-width:520px)]:block [@container(min-width:880px)]:w-16"
              />
              <span className="font-mono font-medium tabular-nums">
                {formatPercent(row.si)}
              </span>
            </span>
            {hasDateColumn ? null : (
              <AsAtNote date={row.date} newest={newest} className="block" />
            )}
          </td>
        );
      case "change":
        return (
          <td key={column} className={base}>
            <Delta value={row.change} reason={row.changeNote} />
          </td>
        );
      case "trend":
        return (
          <td key={column} className={cn(base, "w-px")}>
            <span
              className="ml-auto block w-16 [@container(min-width:440px)]:w-[var(--spark-w)]"
              style={sparkBox}
            >
              {row.series ? (
                <Sparkline
                  data={row.series}
                  tone={row.change === null ? "muted" : "trend"}
                  width={sparkWidth}
                  height={sparkHeight}
                  label={`${row.code} short interest trend`}
                  className="h-auto w-full"
                />
              ) : (
                <Pending
                  width="100%"
                  height="100%"
                  label="Trend not loaded"
                  className="block rounded-md"
                />
              )}
            </span>
          </td>
        );
      case "date":
        return (
          <td
            key={column}
            className={cn(
              base,
              "whitespace-nowrap font-mono text-xs tabular-nums text-muted-foreground",
            )}
          >
            {row.date && newest && row.date < newest ? (
              <time dateTime={row.date}>{formatDay(row.date)}</time>
            ) : (
              <span className="sr-only">
                {newest ? formatDayYear(newest) : ""}
              </span>
            )}
          </td>
        );
    }
  };

  return (
    <div
      className={cn(
        "w-full overflow-hidden rounded-xl border border-border bg-card shadow-highlight [container-type:inline-size]",
        className,
      )}
    >
      <div className="w-full overflow-x-auto">
        <table className="w-full border-collapse text-sm text-foreground">
          <caption className="sr-only">
            {caption ?? "Short positions by stock"}
            {hasDateColumn && newest
              ? `. A blank as-at date means the newest report, ${formatDayYear(newest)}.`
              : null}
          </caption>
          <thead>
            <tr>
              {columns.map((column) => {
                const sorted = sortBy === column;
                return (
                  <th
                    key={column}
                    scope="col"
                    aria-sort={sorted ? sortDirection : undefined}
                    className={cn(
                      eyebrow,
                      "sticky top-0 whitespace-nowrap border-b border-border bg-card font-semibold tracking-[0.08em]",
                      padX,
                      compact ? "py-2.5" : "py-3",
                      NUMERIC.has(column) ? "text-right" : "text-left",
                    )}
                  >
                    {column === "change" && changeLabel
                      ? changeLabel
                      : HEAD[column]}
                    {sorted ? (
                      <span aria-hidden="true">
                        {sortDirection === "descending" ? " \u2193" : " \u2191"}
                      </span>
                    ) : null}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr
                key={row.code}
                className="border-b border-border-subtle transition-colors duration-fast ease-out last:border-b-0 hover:bg-foreground/[0.03] motion-reduce:transition-none"
              >
                {columns.map((column) => cell(column, row, index))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* The caption, drawn outside the scroller so it stays in view when the table scrolls sideways. */}
      {caption ? (
        <p
          aria-hidden="true"
          className="border-t border-border-subtle px-3 pb-4 pt-3 text-xs text-muted-foreground [@container(min-width:520px)]:px-5"
        >
          {caption}
        </p>
      ) : null}
    </div>
  );
}
