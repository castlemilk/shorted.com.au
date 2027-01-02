import { timestampToMs } from "~/@/lib/cache-freshness";
import { formatCompanyName } from "~/@/lib/company-name";
import { compareShortPositions } from "~/@/lib/stocks/short-comparison";

/**
 * The home page's ranked list, as the browser gets it.
 *
 * The API answers each stock with up to 60 dated points as protobuf JSON, about 90 bytes a
 * point. The page needs one figure and one day per point, so a series travels as a start
 * date, day offsets and percentages: about a tenth of the size. Runs on the server for the
 * first render and in the browser for the rows it loads later.
 */
export const HOME_PERIODS = [
  { value: "1m", label: "1M", name: "1 month" },
  { value: "3m", label: "3M", name: "3 months" },
  { value: "6m", label: "6M", name: "6 months" },
  { value: "1y", label: "1Y", name: "1 year" },
  { value: "2y", label: "2Y", name: "2 years" },
  { value: "5y", label: "5Y", name: "5 years" },
  { value: "max", label: "Max", name: "the whole record" },
] as const;
export type HomePeriod = (typeof HOME_PERIODS)[number]["value"];

/** How many stocks the home page ranks. The rest are one link away, at /shorts. */
export const HOME_RANKED = 100;

export interface HomeStock {
  rank: number;
  code: string;
  name: string;
  /** Percent of shares on issue. */
  pct: number;
  /** Percentage points over the period, or null when the two ends cannot be compared. */
  change: number | null;
  /** The figure that `change` is counted from. */
  was?: number;
  /** Why `change` is null. */
  note?: string;
  /** Empty when the ASX has not classified the stock. */
  industry?: string;
}

export interface PackedSeries {
  /** YYYY-MM-DD, the first report. */
  start: string;
  /** Days after `start`, one per value. */
  days: number[];
  values: number[];
}

export interface HomeRow extends HomeStock {
  high: number;
  low: number;
  series: PackedSeries;
}

interface RawPoint {
  timestamp?: unknown;
  shortPosition?: number;
  totalProductInIssue?: number;
}

/** What this reads of a protobuf TimeSeriesData, from either transport. */
export interface RawSeries {
  productCode: string;
  name?: string;
  latestShortPosition: number;
  points?: readonly RawPoint[] | null;
}

const DAY = 86_400_000;
/**
 * A placement, an entitlement offer or a merger moves the percentage with no change in what
 * is short. Small drifts (buybacks, staff shares) happen to most companies every month and
 * leave the figure readable; past a tenth of the register it is not a like for like change.
 */
export const MAX_REGISTER_CHANGE = 0.1;

const round = (value: number) => Math.round(value * 100) / 100;
// ASIC dates a report at midnight in Sydney or UTC, depending on the transport. Eleven hours
// on, both fall on the report's own calendar day.
const dayOf = (ms: number) => new Date(ms + 11 * 3_600_000).toISOString().slice(0, 10);

function changeOver(
  code: string,
  first: { date: string; pct: number; issued?: number },
  last: { date: string; pct: number; issued?: number },
): Pick<HomeStock, "change" | "was" | "note"> {
  const compared = compareShortPositions(code, first, last);
  if (compared.change === null) {
    return {
      change: null,
      note: compared.reason === "consolidation" ? "Share consolidation" : "No earlier report",
    };
  }
  if (first.issued && last.issued && Math.abs(last.issued / first.issued - 1) > MAX_REGISTER_CHANGE) {
    return { change: null, note: "Shares on issue changed" };
  }
  return { change: round(last.pct - first.pct), was: round(first.pct) };
}

/** `leaveOut` names the reports that no line, high or low may take a point from. */
export function toHomeRow(
  raw: RawSeries,
  rank: number,
  industry = "",
  leaveOut: readonly string[] = [],
): HomeRow {
  const points: { date: string; pct: number; issued?: number }[] = [];
  for (const point of raw.points ?? []) {
    const ms = timestampToMs(point?.timestamp);
    const pct = point?.shortPosition;
    if (ms === null || typeof pct !== "number" || !Number.isFinite(pct)) continue;
    const date = dayOf(ms);
    if (leaveOut.includes(date)) continue;
    points.push({ date, pct, issued: point.totalProductInIssue });
  }
  points.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));

  const first = points[0];
  const last = points.at(-1);
  const start = first?.date ?? "";
  const values = points.map(({ pct }) => round(pct));
  const code = raw.productCode;
  return {
    rank,
    code,
    name: formatCompanyName(raw.name ?? "", code) || code,
    pct: round(raw.latestShortPosition),
    ...(first && last
      ? changeOver(code, first, last)
      : { change: null, note: "No earlier report" }),
    ...(industry ? { industry } : {}),
    high: values.length ? Math.max(...values) : round(raw.latestShortPosition),
    low: values.length ? Math.min(...values) : round(raw.latestShortPosition),
    series: {
      start,
      days: points.map(({ date }) => Math.round((Date.parse(date) - Date.parse(start)) / DAY)),
      values,
    },
  };
}

/**
 * The rows to draw for a ranking: the full answer it was read from, history and all, or the saved
 * copy when the two are not the same list. A ranking is also marked as an old report when ASIC has
 * published nothing for over a week, as at Christmas; its history is still there to draw.
 */
export function rowsOfRanking<T extends RawSeries>(
  saved: readonly RawSeries[],
  series: readonly T[] | undefined,
): readonly RawSeries[] {
  const same = saved.every(({ productCode, latestShortPosition }, index) => {
    const row = series?.[index];
    return row?.productCode === productCode && row.latestShortPosition === latestShortPosition;
  });
  return series && saved.length > 0 && same ? series : saved;
}

/**
 * The ranking as its last kept report has it, for a day whose newest report is incomplete: each
 * figure from the end of its own history, and the places worked out again.
 */
export function rankedAgain(rows: readonly HomeRow[]): HomeRow[] {
  return rows
    .map((row) => ({ ...row, pct: row.series.values.at(-1) ?? row.pct }))
    .sort((a, b) => b.pct - a.pct)
    .map((row, index) => ({ ...row, rank: index + 1 }));
}

/** The dates of a packed series, YYYY-MM-DD. */
export function seriesDates({ start, days }: PackedSeries): string[] {
  const from = Date.parse(start);
  return days.map((day) => new Date(from + day * DAY).toISOString().slice(0, 10));
}

/** A row without its history: what the treemap and the table need of the other ninety. */
export function toHomeStock({ rank, code, name, pct, change, was, note, industry }: HomeRow): HomeStock {
  return {
    rank,
    code,
    name,
    pct,
    change,
    ...(was === undefined ? {} : { was }),
    ...(note ? { note } : {}),
    ...(industry ? { industry } : {}),
  };
}

/** What a row opens to: the three things its line cannot say. Each only when it is known. */
export interface HomeFacts {
  /** Days of normal trading to buy back what is sold short. */
  days?: number;
  /** Dollars sold short, at the last price. */
  dollars?: number;
  /** The share price's change over about a month, in percent. */
  price?: number;
}
