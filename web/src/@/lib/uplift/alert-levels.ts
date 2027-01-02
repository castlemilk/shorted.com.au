import { shortDate } from "~/@/components/uplift/format";

/**
 * What an alert on a level would have done over the history a reader is looking at. The rules are
 * the evaluator's own (services/jobs/internal/jobs/alerts/evaluate.go): an alert fires on the
 * report that takes a stock from below its level to the level or over it, never while it stays there.
 */
export interface LevelPoint {
  /** YYYY-MM-DD */
  date: string;
  /** Percent of shares sold short, to two places. */
  value: number;
}

export const LEVEL_STEP = 0.5;
export const LEVEL_LEAST = 0.5;
export const LEVEL_MOST = 50;

/** The nearest level that can be set. */
export function toLevel(value: number): number {
  const stepped = Math.round(value / LEVEL_STEP) * LEVEL_STEP;
  return Math.min(LEVEL_MOST, Math.max(LEVEL_LEAST, stepped));
}

/** The round levels that fall inside a chart, six at most. */
export function levelTicks(low: number, high: number): number[] {
  const step = [0.5, 1, 2, 5, 10].find((size) => (high - low) / size <= 6) ?? 20;
  const first = Math.ceil(low / step);
  return Array.from({ length: Math.floor(high / step) - first + 1 }, (_, index) => (first + index) * step);
}

/** Where the level starts: the first whole percent clear of where the stock is. */
export function firstLevel(now: number | undefined): number {
  return now === undefined ? 10 : toLevel(Math.ceil(now + 0.25));
}

const DAY = 86_400_000;
const mondayOf = (date: string) => {
  const ms = Date.parse(date);
  return ms - ((new Date(ms).getUTCDay() + 6) % 7) * DAY;
};

/** The last report of each week, which is what a weekly alert compares. */
export function weekly(points: readonly LevelPoint[]): LevelPoint[] {
  return points.filter((point, at) => {
    const next = points[at + 1];
    return !next || mondayOf(next.date) !== mondayOf(point.date);
  });
}

/** The reports that would have set off an alert on `level`, oldest first. */
export function crossings(points: readonly LevelPoint[], level: number): LevelPoint[] {
  return points.filter((point, at) => at > 0 && points[at - 1]!.value < level && point.value >= level);
}

/** The biggest rise from one report to the next, in points. Null when it never rose. */
export function biggestJump(points: readonly LevelPoint[]): number | null {
  let most = 0;
  points.forEach((point, at) => {
    if (at > 0) most = Math.max(most, point.value - points[at - 1]!.value);
  });
  return most >= 0.005 ? Math.round(most * 100) / 100 : null;
}

const MONTHS =
  "January February March April May June July August September October November December".split(" ");
export const monthOf = (date: string) => MONTHS[Number(date.slice(5, 7)) - 1] ?? "";
/** `2026-12-18` as `18 December`. */
export const longDate = (date: string) => `${Number(date.slice(8, 10))} ${monthOf(date)}`;

const list = (parts: readonly string[]) =>
  parts.length < 2 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;

/** What the level means for this stock, in words. Empty without a history to say it from. */
export function levelSentence(points: readonly LevelPoint[], level: number): string {
  const first = points[0];
  const last = points.at(-1);
  if (!first || !last || points.length < 2) return "";
  const since = monthOf(first.date);
  const fired = crossings(points, level);
  const days = list(fired.slice(-3).map(({ date }) => shortDate(date)));
  if (last.value >= level) {
    return fired.length > 0
      ? `It’s already above ${level}%. You’d hear when it drops below and climbs back, as it did on ${days}.`
      : `It has been above ${level}% since ${since}, so this may stay quiet for a while.`;
  }
  if (fired.length === 0) {
    return `It hasn’t been this high since ${since}. It’s ${(level - last.value).toFixed(2)} points away.`;
  }
  const often = fired.length === 1 ? "once" : `${fired.length} times`;
  return `Since ${since}, this would have emailed you ${often}, ${fired.length > 3 ? "most recently " : ""}on ${days}.`;
}
