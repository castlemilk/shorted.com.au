/**
 * One ranked short position as the list, the table and the treemap draw it.
 *
 * The same row feeds all three so a figure cannot read differently between
 * them. Every figure a source did not supply is `null`, never 0: a component
 * draws "n/a" for it (and the note, when one is given), it never invents one.
 */
export interface ShortRow {
  /** ASX code, upper case. */
  code: string;
  /** Company name as served (already cleaned). */
  name: string;
  /** A logo URL known to resolve, or null: the code's initials are drawn. */
  logoSrc: string | null;
  /** Industry name, or null when the company has none on record. */
  industry: string | null;
  /** Reported short interest on `date`, as a percentage of issued capital. */
  si: number;
  /** ISO date (YYYY-MM-DD) of `si`. A row older than the page's date says so. */
  date: string;
  /** Change over the period in percentage points; null when no comparable figure exists. */
  change: number | null;
  /** Why `change` is null, in a few words, when that is known. */
  changeNote?: string;
  /**
   * Short interest over the period, one value per entry of the shared date
   * axis the page passes beside the rows; null is a gap. `null` for the whole
   * series means the trend was not loaded.
   */
  series: (number | null)[] | null;
}

/** Rows grouped under one industry, for the treemap and the industry tables. */
export interface ShortRowGroup {
  /** Industry name as shown. */
  name: string;
  /** `/industry/<slug>` target, or null when the group has no page. */
  href: string | null;
  rows: ShortRow[];
}

/** A period a ranking can be read over, with the label the picker shows. */
export interface ShortPeriod {
  /** API period key, e.g. "1m" or "3m". */
  key: string;
  /** Picker label, e.g. "1M". */
  label: string;
}
