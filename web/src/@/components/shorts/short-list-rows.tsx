import { cn } from "@/lib/utils";
import { formatDay, formatPercent, formatSigned } from "@/lib/format-figures";
import type { ShortRow } from "@/lib/shorts/rows";

/*
 * The row pieces the ranked list (client) and the table (server) share, so a
 * figure, its meter and its date read the same in both. No hooks and no
 * "use client": each piece renders on either side of the boundary.
 */

/** The newest `date` among the rows (ISO strings compare as calendar days). Empty string when there are none. */
export function newestDate(rows: readonly Pick<ShortRow, "date">[]): string {
  let newest = "";
  for (const row of rows) if (row.date > newest) newest = row.date;
  return newest;
}

/** How full the short-interest meter is, 0 to 100, against `barMax` percent. */
export function barPercent(si: number, barMax: number): number {
  if (!Number.isFinite(si) || si <= 0 || !(barMax > 0)) return 0;
  return Math.min(100, (si / barMax) * 100);
}

/**
 * The thin meter under or beside a short-interest figure: a track the width of
 * `barMax`, filled to the figure. Decorative; the figure beside it is the read.
 */
export function SiMeter({
  si,
  barMax,
  className,
}: {
  si: number;
  barMax: number;
  /** Sets the track's size (width and height). */
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn("block overflow-hidden rounded-full bg-border", className)}
    >
      <span
        className="block h-full rounded-full bg-chart-1"
        style={{ width: `${barPercent(si, barMax)}%` }}
      />
    </span>
  );
}

/**
 * The date a row's figure is from, written only when it is older than the
 * newest among the rows, so an old figure is never passed off as current.
 */
export function AsAtNote({
  date,
  newest,
  className,
}: {
  date: string;
  newest: string;
  className?: string;
}) {
  if (!date || !newest || date >= newest) return null;
  return (
    <span
      className={cn(
        "whitespace-nowrap text-[11px] leading-4 text-muted-foreground",
        className,
      )}
    >
      at <time dateTime={date}>{formatDay(date)}</time>
    </span>
  );
}

/**
 * A row's accessible name: "LOT, Lotus Resources, rank 1, 16.95% short,
 * +0.07 pp over 3M". A missing change says why rather than reading as 0.
 */
export function rowAccessibleName(
  row: ShortRow,
  rank: number,
  periodLabel: string | undefined,
  newest: string,
): string {
  const parts = [
    row.code,
    row.name,
    `rank ${rank}`,
    `${formatPercent(row.si)} short`,
  ];
  if (newest && row.date < newest) parts.push(`as at ${formatDay(row.date)}`);
  const over = periodLabel ? ` over ${periodLabel}` : "";
  if (row.change !== null && Number.isFinite(row.change)) {
    parts.push(`${formatSigned(row.change)} pp${over}`);
  } else {
    parts.push(
      `change${over} not available${row.changeNote ? `: ${row.changeNote}` : ""}`,
    );
  }
  return parts.join(", ");
}
