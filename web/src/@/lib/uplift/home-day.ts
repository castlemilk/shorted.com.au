import { compareShortPositions } from "~/@/lib/stocks/short-comparison";
import { MAX_REGISTER_CHANGE } from "./home-shorts";

/**
 * The day's story on the home page: what the newest ASIC report changed among the most shorted
 * companies. Worked out from whole reports, so a place in the ranking is a real one, and every
 * figure in it can be checked against the two reports it names. It never says why.
 */

/** One company in one report. Funds are left out before it gets here. */
export interface Reported {
  code: string;
  name: string;
  pct: number;
  /** Shares on issue, when the report has them. */
  issued?: number;
  industry?: string;
}
export interface Report {
  /** YYYY-MM-DD. */
  date: string;
  /** Most shorted first. */
  rows: readonly Reported[];
}

export interface DayMove {
  code: string;
  name: string;
  industry?: string;
  /** Percentage points. */
  change: number;
  /** Its place in each report. */
  from: number;
  to: number;
}
export interface DayStory {
  /**
   * - "move": one company's move leads.
   * - "quiet": nothing among the top 20 moved much that day, so the month's biggest move leads.
   * - "incomplete": nearly all of the top 20 moved the same way at once, which looks like filings
   *   that were missing. Nothing is compared with such a report.
   */
  kind: "move" | "quiet" | "incomplete";
  date: string;
  /** The report it is compared with. */
  since: string;
  lead?: DayMove & {
    /** The companies it passed, in the order it met them. */
    passed: string[];
  };
  sides: (DayMove & { label: string })[];
  /** For an incomplete report: how many of the top 20 moved the same way, and which. */
  together?: { count: number; of: number; way: "fell" | "rose" };
}

/** Known to have been incomplete. The rest are found by `incompleteReports`. */
export const KNOWN_INCOMPLETE = ["2026-12-08", "2026-12-10"] as const;

const TOP = 20;
const RANKED = 100;
/** Nearly all of the top 20. A real day moves some up and some down. */
const TOGETHER = 17;
/** Small drifts the same way are a slow day, not missing filings. */
const TOGETHER_MEDIAN = 0.25;
/** A smaller move is not worth a place at the top of the page. */
const WORTH_SAYING = 0.1;

const round = (value: number) => Math.round(value * 100) / 100;
const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

/** Whether nearly all of `now` moved the same way from `before`, by a real amount. */
export function movedTogether(
  before: ReadonlyMap<string, number>,
  now: readonly { code: string; pct: number }[],
): NonNullable<DayStory["together"]> | null {
  const changes = now.flatMap(({ code, pct }) => {
    const was = before.get(code);
    return was === undefined ? [] : [round(pct - was)];
  });
  const fell = changes.filter((change) => change < 0);
  const rose = changes.filter((change) => change > 0);
  const most = fell.length >= rose.length ? fell : rose;
  if (most.length < TOGETHER || Math.abs(median(most)) < TOGETHER_MEDIAN) return null;
  return { count: most.length, of: changes.length, way: most === fell ? "fell" : "rose" };
}

/**
 * The reports that look incomplete, from the daily history of the top 20. Each is compared with
 * the last one that does not, so the day the filings come back is not taken for another.
 */
export function incompleteReports(
  histories: readonly { code: string; dates: readonly string[]; values: readonly number[] }[],
): string[] {
  const days = new Map<string, Map<string, number>>();
  for (const { code, dates, values } of histories.slice(0, TOP)) {
    dates.forEach((date, index) => {
      const day = days.get(date) ?? new Map<string, number>();
      day.set(code, values[index]!);
      days.set(date, day);
    });
  }
  const bad: string[] = [];
  let good: Map<string, number> | null = null;
  let since = 0;
  for (const date of [...days.keys()].sort()) {
    const day = days.get(date)!;
    const now = [...day].map(([code, pct]) => ({ code, pct }));
    // Filings come back within days. A change that lasts is the market's, however wide.
    if (good && since < 3 && movedTogether(good, now)?.way === "fell") {
      bad.push(date);
      since += 1;
      continue;
    }
    good = day;
    since = 0;
  }
  return bad;
}

interface Pair {
  moves: DayMove[];
  before: Report;
  now: Report;
}

/** Every one of the 100 most shorted whose figures in both reports can be compared. */
function compare(before: Report, now: Report): Pair {
  const places = new Map(before.rows.map((row, index) => [row.code, { ...row, place: index + 1 }]));
  const moves = now.rows.slice(0, RANKED).flatMap((row, index): DayMove[] => {
    const was = places.get(row.code);
    if (!was) return [];
    const { change } = compareShortPositions(
      row.code,
      { date: before.date, pct: was.pct },
      { date: now.date, pct: row.pct },
    );
    if (change === null) return [];
    if (was.issued && row.issued && Math.abs(row.issued / was.issued - 1) > MAX_REGISTER_CHANGE) return [];
    return [
      {
        code: row.code,
        name: row.name,
        ...(row.industry ? { industry: row.industry } : {}),
        change: round(change),
        from: was.place,
        to: index + 1,
      },
    ];
  });
  return { moves, before, now };
}

const bySize = (a: DayMove, b: DayMove) => Math.abs(b.change) - Math.abs(a.change);

function tell(kind: "move" | "quiet", { moves, before, now }: Pair): DayStory | null {
  const worth = moves.filter(({ change }) => Math.abs(change) >= WORTH_SAYING).sort(bySize);
  const lead = worth[0];
  if (!lead) return null;
  const up = lead.change > 0;
  const placeNow = new Map(now.rows.map(({ code }, index) => [code, index + 1]));
  const between = before.rows
    .map(({ code }, index) => ({ code, place: index + 1 }))
    .filter(({ code, place }) => {
      const after = placeNow.get(code);
      if (code === lead.code || after === undefined) return false;
      return up ? place < lead.from && after > lead.to : place > lead.from && after < lead.to;
    });
  // Upwards it met the one just above it first.
  if (up) between.reverse();

  const other = worth.find(({ change }) => change > 0 !== up);
  const outside = worth.find((move) => move.to > TOP && move !== lead && move !== other);
  return {
    kind,
    date: now.date,
    since: before.date,
    lead: { ...lead, passed: between.map(({ code }) => code) },
    sides: [
      ...(other ? [{ label: up ? "Biggest fall" : "Biggest rise", ...other }] : []),
      ...(outside ? [{ label: "Outside the top 20", ...outside }] : []),
    ],
  };
}

/**
 * The story of the newest report. `before` is the last good report before it and `month` one from
 * about a month ago, for a day on which little moved. Null when there is nothing to compare.
 */
export function dayStory(now: Report, before?: Report, month?: Report): DayStory | null {
  if (!before || before.rows.length === 0 || now.rows.length === 0) return null;
  const top = now.rows.slice(0, TOP);
  const were = new Map(before.rows.map(({ code, pct }) => [code, pct]));
  const together = movedTogether(were, top);
  if (together) {
    return { kind: "incomplete", date: now.date, since: before.date, sides: [], together };
  }
  const day = compare(before, now);
  const busy =
    now.rows[0]!.code !== before.rows[0]!.code ||
    day.moves.some(({ change, to, from }) => Math.min(to, from) <= TOP && Math.abs(change) >= 1);
  if (busy || !month) return tell("move", day);
  return tell("quiet", compare(month, now)) ?? tell("move", day);
}

/** `9` as `9th`. */
export function ordinal(place: number): string {
  const tens = place % 100;
  const end = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][place % 10] ?? "th");
  return `${place}${end}`;
}

const LONG = "January February March April May June July August September October November December".split(" ");
/** `2026-12-18` as `18 December`, or `18 December 2026`. */
export function longDay(iso: string, withYear = false): string {
  const [year, month, day] = iso.split("-");
  const name = LONG[Number(month) - 1];
  return name && day ? `${Number(day)} ${name}${withYear ? ` ${year}` : ""}` : iso;
}
