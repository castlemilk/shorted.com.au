/**
 * Which of ASIC's reports look incomplete, from the histories of the most shorted companies.
 * Nothing on the home page is compared with one, or takes a figure from it.
 */

/** Known to have been incomplete. The rest are found by `incompleteReports`. */
export const KNOWN_INCOMPLETE = ["2026-12-08", "2026-12-10"] as const;

const TOP = 20;
/** Nearly all of the top 20. A real day moves some up and some down. */
const TOGETHER = 17;
/** Small drifts the same way are a slow day, not missing filings. */
const TOGETHER_MEDIAN = 0.25;

const round = (value: number) => Math.round(value * 100) / 100;
const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1] ?? 0;

/** Whether nearly all of them fell from `before` to `now`, by a real amount. */
function fellTogether(before: ReadonlyMap<string, number>, now: ReadonlyMap<string, number>): boolean {
  const falls = [...now]
    .map(([code, pct]) => round(pct - (before.get(code) ?? pct)))
    .filter((change) => change < 0);
  return falls.length >= TOGETHER && Math.abs(median(falls)) >= TOGETHER_MEDIAN;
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
    // Filings come back within days. A change that lasts is the market's, however wide.
    if (good && since < 3 && fellTogether(good, day)) {
      bad.push(date);
      since += 1;
      continue;
    }
    good = day;
    since = 0;
  }
  return bad;
}

const LONG = "January February March April May June July August September October November December".split(" ");
/** `2026-12-18` as `18 December`, or `18 December 2026`. */
export function longDay(iso: string, withYear = false): string {
  const [year, month, day] = iso.split("-");
  const name = LONG[Number(month) - 1];
  return name && day ? `${Number(day)} ${name}${withYear ? ` ${year}` : ""}` : iso;
}
