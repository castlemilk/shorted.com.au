"use client";

import Link from "next/link";
import { memo, useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import { formatDayYear, formatPercent } from "@/lib/format-figures";
import type { ShortRow } from "@/lib/shorts/rows";
import { stockTabHref } from "@/lib/stocks/stock-tabs";
import { eyebrow, ticker } from "@/lib/uplift/typography";
import { Button } from "@/components/ui/button";
import { Delta } from "@/components/ui/delta";
import { Pending } from "@/components/ui/pending";
import { RangeLinks, type RangeLinkItem } from "@/components/ui/range-links";
import { SparklineLive } from "@/components/ui/sparkline-live";
import { StockLogo } from "@/components/ui/stock-logo";
import {
  AsAtNote,
  SiMeter,
  newestDate,
  rowAccessibleName,
} from "./short-list-rows";

export interface ShortListProps {
  /** The list's heading ("Most shorted ASX stocks"). Also names the card for assistive tech. */
  title: string;
  /** Every row the list can show, ranked. Only the first `initial` are drawn at first. */
  rows: readonly ShortRow[];
  /** The shared date axis: one ISO date per value of every row's `series`. */
  dates: readonly string[];
  /** The period the change and the trend are over, as the picker labels it ("3M"). */
  periodLabel: string;
  /** How many positions the ranking holds, for the status line ("40 of 100"). */
  total: number;
  /** Rows drawn on the server. Default 20. */
  initial?: number;
  /** Rows revealed each time. Default 10. */
  step?: number;
  /** The card's height in px; the rows scroll inside it. Default 720. */
  height?: number;
  /** The short interest, in percent, that fills the meter. Default 20. */
  barMax?: number;
  /** Where every reported position is listed. Shown in the footer and at the end. */
  allHref?: string;
  /** Default "All reported positions". */
  allLabel?: string;
  /** ISO date the ranking is as at. Default the newest date among the rows. */
  asAt?: string;
  /** The periods as links (each its own URL). Without them the period label is shown. */
  periods?: readonly RangeLinkItem[];
  className?: string;
}

/** Intrinsic size of a row's trend; CSS scales it to the column. */
const SPARK_W = 200;
const SPARK_H = 48;

/*
 * One grid for the row and the column heads, sized by the LIST's width (a
 * container query), not the viewport's, so the list fits whatever column it is
 * placed in. Under 600px the row is two lines (figure beside the name, change
 * and trend under them); from 600px it is one line of six columns, the trend
 * column 140px, and 200px from 760px.
 */
const ROW_GRID =
  "grid grid-cols-[24px_32px_minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-1.5 px-4 py-3 [@container(min-width:600px)]:h-[72px] [@container(min-width:600px)]:grid-cols-[28px_32px_minmax(0,1fr)_88px_88px_140px] [@container(min-width:600px)]:gap-x-3.5 [@container(min-width:600px)]:px-5 [@container(min-width:600px)]:py-0 [@container(min-width:760px)]:grid-cols-[28px_32px_minmax(0,1fr)_88px_88px_200px]";

interface RowProps {
  row: ShortRow;
  rank: number;
  periodLabel: string;
  dates: readonly string[];
  barMax: number;
  newest: string;
}

/** One ranked stock. Memoised: revealing more rows does not redraw the ones shown. */
const ShortListRow = memo(function ShortListRow({
  row,
  rank,
  periodLabel,
  dates,
  barMax,
  newest,
}: RowProps) {
  const hasChange = row.change !== null && Number.isFinite(row.change);
  return (
    <li className="border-t border-border-subtle first:border-t-0">
      <Link
        href={stockTabHref(row.code, "overview")}
        prefetch={false}
        aria-label={rowAccessibleName(row, rank, periodLabel, newest)}
        className={cn(
          ROW_GRID,
          "text-foreground transition-colors duration-fast ease-out hover:bg-foreground/[0.03] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none",
        )}
      >
        <span className="col-start-1 row-start-1 text-right font-mono text-xs font-medium tabular-nums text-muted-foreground">
          {rank}
        </span>
        <StockLogo
          code={row.code}
          src={row.logoSrc}
          size={32}
          className="col-start-2 row-start-1"
        />
        <span className="col-start-3 row-start-1 flex min-w-0 flex-col gap-0.5">
          <span className={ticker}>{row.code}</span>
          <span className="truncate text-[13px] text-muted-foreground">
            {row.name}
          </span>
        </span>
        <span className="col-start-4 row-start-1 flex flex-col items-end gap-1.5">
          <span className="font-mono text-[17px] font-medium leading-5 tabular-nums">
            {formatPercent(row.si)}
          </span>
          <SiMeter si={row.si} barMax={barMax} className="h-[3px] w-16" />
          <AsAtNote date={row.date} newest={newest} />
        </span>
        <span className="col-start-3 row-start-2 flex min-w-0 items-baseline gap-2 [@container(min-width:600px)]:col-start-5 [@container(min-width:600px)]:row-start-1 [@container(min-width:600px)]:flex-col [@container(min-width:600px)]:items-end [@container(min-width:600px)]:gap-0.5 [@container(min-width:600px)]:text-right">
          <Delta value={row.change} reason={row.changeNote} />
          {!hasChange && row.changeNote ? (
            <span
              aria-hidden="true"
              className="line-clamp-1 min-w-0 text-[11px] leading-[1.25] text-muted-foreground [@container(min-width:600px)]:line-clamp-2"
            >
              {row.changeNote}
            </span>
          ) : null}
        </span>
        <span className="col-start-4 row-start-2 flex w-[120px] justify-end [@container(min-width:600px)]:col-start-6 [@container(min-width:600px)]:row-start-1 [@container(min-width:600px)]:w-auto">
          {row.series ? (
            <SparklineLive
              data={row.series}
              dates={dates}
              unit="%"
              tone={hasChange ? "trend" : "muted"}
              markers
              width={SPARK_W}
              height={SPARK_H}
              label={`${row.code} short interest, ${periodLabel}`}
              className="h-auto w-full"
            />
          ) : (
            <Pending
              width="100%"
              label="Trend not loaded"
              className="block aspect-[25/6] h-auto rounded-md"
            />
          )}
        </span>
      </Link>
    </li>
  );
});

/**
 * The ranked list of most shorted stocks: one dense row per stock with its
 * figure, its change over the period and a trend you can read with a pointer.
 *
 * A client island. The first `initial` rows are in the server HTML as real
 * links; the rest arrive as data and are revealed `step` at a time as the
 * scrolling region nears its end, or by the "Load more" button, so it works by
 * keyboard. The status line is announced politely. Nothing is invented: a
 * missing change is n/a with its note (its trend drawn muted, claiming no
 * direction), a trend not loaded is a placeholder,
 * and a figure older than the rest carries its own date.
 */
export function ShortList({
  title,
  rows,
  dates,
  periodLabel,
  total,
  initial = 20,
  step = 10,
  height = 720,
  barMax = 20,
  allHref,
  allLabel = "All reported positions",
  asAt,
  periods,
  className,
}: ShortListProps) {
  const [shown, setShown] = useState(() => Math.min(initial, rows.length));
  const regionRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  /** Set by the button: the index of the first row it revealed, which takes focus. */
  const focusFrom = useRef<number | null>(null);

  const visible = Math.min(shown, rows.length);
  const more = visible < rows.length;
  const newest = newestDate(rows);
  const asAtDate = asAt ?? newest;
  const nextCount = Math.min(step, rows.length - visible);

  // Reveal the next rows as the end of the scrolling region comes within three rows.
  useEffect(() => {
    if (!more) return;
    const root = regionRef.current;
    const target = sentinelRef.current;
    if (!root || !target || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShown((current) => Math.min(rows.length, current + step));
        }
      },
      { root, rootMargin: "0px 0px 216px 0px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [visible, more, rows.length, step]);

  // After the button reveals rows, move focus to the first new one so the keyboard carries on from there.
  useEffect(() => {
    const from = focusFrom.current;
    if (from === null) return;
    focusFrom.current = null;
    listRef.current?.children[from]
      ?.querySelector<HTMLAnchorElement>("a")
      ?.focus();
  }, [visible]);

  const loadMore = () => {
    if (!more) return;
    focusFrom.current = visible;
    setShown(Math.min(rows.length, visible + step));
  };

  const status = more
    ? `${visible} of ${total}`
    : rows.length >= total
      ? `All ${total} shown`
      : `${rows.length} of ${total} shown`;

  return (
    <section
      aria-label={title}
      className={cn(
        "flex min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card text-foreground shadow-highlight [container-type:inline-size]",
        className,
      )}
      style={{ height }}
    >
      <header className="flex flex-none flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-2.5 [@container(min-width:600px)]:min-h-14 [@container(min-width:600px)]:px-5">
        <div className="min-w-0">
          <h2 className="text-base font-semibold leading-[22px] tracking-[-0.005em]">
            {title}
          </h2>
          {asAtDate ? (
            <p className="text-xs text-muted-foreground">
              Ranked by short interest, as at{" "}
              <time dateTime={asAtDate}>{formatDayYear(asAtDate)}</time>
            </p>
          ) : null}
        </div>
        {periods && periods.length > 0 ? (
          <RangeLinks items={periods} label="Ranking period" />
        ) : (
          <span className="rounded-sm border border-border bg-sunken px-2 py-0.5 font-mono text-xs font-medium text-muted-foreground">
            <span className="sr-only">Period </span>
            {periodLabel}
          </span>
        )}
      </header>

      <div
        aria-hidden="true"
        className={cn(
          ROW_GRID,
          eyebrow,
          "hidden h-9 flex-none border-b border-border-subtle font-medium tracking-[0.04em] [@container(min-width:600px)]:grid [@container(min-width:600px)]:h-9",
        )}
      >
        <span className="text-right">#</span>
        <span className="col-span-2">Stock</span>
        <span className="text-right">Short</span>
        <span className="text-right">Change {periodLabel}</span>
        <span className="text-right">Trend, {periodLabel}</span>
      </div>

      <div
        ref={regionRef}
        // A scrolling region must take focus so a keyboard can scroll it (WCAG 2.1.1).
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
        tabIndex={0}
        role="region"
        aria-label={`${title}, ranked list`}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain [scrollbar-width:thin] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        {rows.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted-foreground">
            No short positions to show.
          </p>
        ) : (
          <ol ref={listRef} className="m-0 list-none p-0">
            {rows.slice(0, visible).map((row, index) => (
              <ShortListRow
                key={row.code}
                row={row}
                rank={index + 1}
                periodLabel={periodLabel}
                dates={dates}
                barMax={barMax}
                newest={newest}
              />
            ))}
          </ol>
        )}
        {more ? (
          <div ref={sentinelRef} aria-hidden="true" className="h-px" />
        ) : null}
        {!more && rows.length > 0 ? (
          <div className="flex min-h-[72px] flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-border bg-sunken px-4 py-3 text-sm text-muted-foreground [@container(min-width:600px)]:px-5">
            <span>That is the top {rows.length}.</span>
            {allHref ? (
              <Link
                href={allHref}
                prefetch={false}
                className="rounded-sm font-medium text-primary hover:underline hover:underline-offset-[3px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                {allLabel}
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>

      <footer className="flex flex-none flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border px-4 py-2 [@container(min-width:600px)]:px-5">
        <p
          aria-live="polite"
          className="font-mono text-xs tabular-nums text-muted-foreground"
        >
          {status}
        </p>
        {more ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {allHref ? (
              <Link
                href={allHref}
                prefetch={false}
                className="rounded-sm text-[13px] font-medium text-primary hover:underline hover:underline-offset-[3px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                {allLabel}
              </Link>
            ) : null}
            <Button type="button" variant="outline" onClick={loadMore}>
              Load {nextCount} more
            </Button>
          </div>
        ) : null}
      </footer>
    </section>
  );
}
