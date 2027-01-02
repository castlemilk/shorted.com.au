import { fixed } from "~/@/components/uplift/format";
import type { HomeRow, HomeStock } from "./home-shorts";
import { sectorNamed, type SectorId } from "./sectors";

/**
 * What the home page's explorer works out from the report: the order, the sentence over it, and
 * the scales of its drawings. Plain functions, tested alone.
 */

/** A ranked company. Its history comes later for all but the first ten. */
export type Company = HomeStock & { sector: SectorId } & Partial<Pick<HomeRow, "high" | "low" | "series">>;

export const ORDERS = [
  { value: "short", label: "Most shorted" },
  { value: "up", label: "Added most" },
  { value: "down", label: "Dropped most" },
] as const;
export type Order = (typeof ORDERS)[number]["value"];
export type Only = SectorId | "all";

/** Companies of the whole hundred that the sentences speak of. */
export const TOP = 20;
/** A change of this many points is worth a colour. */
export const MOVED = 2;

const round = (value: number) => Math.round(value * 100) / 100;

/** What was sold short when the period began, or null without a fair comparison. */
export const before = ({ pct, change, was }: Pick<Company, "pct" | "change" | "was">) =>
  change === null ? null : (was ?? round(pct - change));

export const inSector = (companies: readonly Company[], only: Only) =>
  only === "all" ? [...companies] : companies.filter(({ sector }) => sector === only);

/** The companies to show, first to last. Those that did not move that way are left out. */
export function arrange(companies: readonly Company[], only: Only, order: Order): Company[] {
  const some = inSector(companies, only);
  if (order === "short") return some.sort((a, b) => a.rank - b.rank);
  const way = order === "up" ? 1 : -1;
  return some
    .filter(({ change }) => change !== null && change * way > 0)
    .sort((a, b) => (b.change! - a.change!) * way || a.rank - b.rank);
}

/** Up, down, neither, or not to be compared. */
export type Tone = "up" | "down" | "still" | "unknown";
export const toneOf = ({ change }: Pick<Company, "change">): Tone =>
  change === null ? "unknown" : change >= MOVED ? "up" : change <= -MOVED ? "down" : "still";

/** In points: under the first, a change is no change worth a colour on the map. */
export const STEPS = [1, 2, 4] as const;
/** How deep a tile's colour goes, and which way: 3 to -3, or 0. */
export function depthOf({ change }: Pick<Company, "change">): number {
  if (change === null) return 0;
  const size = STEPS.filter((step) => Math.abs(change) >= step).length;
  return change < 0 && size > 0 ? -size : size;
}

/** Whether a company is one of those asked for, in a view that goes on showing the others. */
export const asked = (company: Company, only: Only, order: Order) =>
  (only === "all" || company.sector === only) && (order === "short" || toneOf(company) === order);

const COUNTS =
  "No One Two Three Four Five Six Seven Eight Nine Ten Eleven Twelve Thirteen Fourteen Fifteen Sixteen Seventeen Eighteen Nineteen Twenty".split(
    " ",
  );

/**
 * The sentence over the explorer: the answer to what was asked of it. `day` is the newest
 * report's own headline, for the page as it opens.
 */
export function reading(companies: readonly Company[], only: Only, order: Order, day: string | null): string | null {
  if (companies.length === 0) return day;
  const list = arrange(companies, only, order);
  const first = list[0];
  const word = only === "all" ? "" : sectorNamed(only).word;
  if (order === "short") {
    if (only === "all" || !first) return day;
    const top = list.filter(({ rank }) => rank <= TOP).length;
    return top > 1
      ? `${COUNTS[top]} of the ${TOP} most shorted companies are in ${word}.`
      : `${first.name} is the most shorted in ${word}, at ${fixed(first.pct, 2)}%.`;
  }
  if (!first) return `Nothing ${order === "up" ? "rose" : "dropped"}${word && ` in ${word}`}.`;
  return `${first.name} ${order === "up" ? "added" : "dropped"} most${word && ` in ${word}`}, from ${fixed(before(first), 2)}% to ${fixed(first.pct, 2)}%.`;
}

const ORDINAL = ["th", "st", "nd", "rd"];
/** `Most shorted`, `2nd most shorted`. */
export function placeOf(rank: number): string {
  if (rank === 1) return "Most shorted";
  const tens = rank % 100;
  return `${rank}${(tens > 10 && tens < 14 ? undefined : ORDINAL[rank % 10]) ?? "th"} most shorted`;
}

export interface Scale {
  low: number;
  high: number;
  ticks: number[];
}
/** Round steps over some values. `ground` keeps zero in it, for a bar; a line starts where it may. */
export function scaleOf(values: readonly number[], most: number, ground = false): Scale {
  const top = Math.max(...values, 0);
  const foot = ground ? 0 : Math.min(...values);
  const span = Math.max(top - foot, ground ? top : 1);
  const step = [0.5, 1, 2, 5, 10, 20, 25].find((size) => span / size <= most) ?? 50;
  // A bar ends where it ends; a line has a step over and under it.
  const low = ground ? 0 : Math.floor(foot / step) * step;
  const high = ground ? top * 1.04 || 1 : Math.max(Math.ceil(top / step) * step, low + step);
  const ticks: number[] = [];
  for (let tick = low; tick <= high + 1e-9; tick += step) ticks.push(round(tick));
  return { low, high, ticks };
}
/** The same for many companies at once: no wider than they are, with the steps that fall inside. */
export function closeScale(values: readonly number[], most: number): Scale {
  if (values.length === 0) return { low: 0, high: 1, ticks: [] };
  const [foot, top] = [Math.min(...values), Math.max(...values)];
  const room = Math.max(top - foot, 1) * 0.04;
  const [low, high] = [Math.max(0, foot - room), top + room];
  const { ticks } = scaleOf([foot, top], most);
  return { low, high, ticks: ticks.filter((tick) => tick >= low && tick <= high) };
}
/** How far along a scale, in percent. */
export const along = ({ low, high }: Scale, value: number) => round(((value - low) / (high - low)) * 100);

const DAY = 86_400_000;
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/**
 * Marks along a stretch of days: the firsts of months, or of years where that is long. `at` is in
 * percent, and none stands so near an end that its word would be cut.
 */
export function dateMarks(start: string, days: number, most: number): { at: number; label: string }[] {
  const from = new Date(Date.parse(start));
  if (!days || Number.isNaN(from.getTime())) return [];
  const all: { at: number; label: string; month: number }[] = [];
  for (let month = 1; ; month += 1) {
    const first = Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + month, 1);
    const at = ((first - from.getTime()) / DAY / days) * 100;
    if (at > 96) break;
    const date = new Date(first);
    const year = date.getUTCMonth() === 0;
    if (at >= 4) all.push({ at: round(at), label: year ? String(date.getUTCFullYear()) : MONTHS[date.getUTCMonth()]!, month: date.getUTCMonth() });
  }
  if (all.length === 0) return [{ at: 50, label: dayName(from.getTime() + (days / 2) * DAY) }];
  for (const every of [1, 2, 3, 6, 12]) {
    const some = all.filter(({ month }) => month % every === 0);
    if (some.length <= most && some.length > 0) return some;
  }
  const years = all.filter(({ month }) => month === 0);
  const every = Math.ceil(years.length / most);
  return years.filter((_, index) => index % every === Math.floor(every / 2));
}
const dayName = (time: number) => `${new Date(time).getUTCDate()} ${MONTHS[new Date(time).getUTCMonth()]}`;

/** Under this a line is nearly level, whatever the scale of its own box says. */
const LEAST_SWING = 1.5;
/** A company's history as a small line: points in percent of its box. */
export function sparkOf({ days, values }: HomeRow["series"]): { xs: number[]; ys: number[] } | null {
  const last = values.length - 1;
  if (last < 1) return null;
  const [high, low] = [Math.max(...values), Math.min(...values)];
  const span = Math.max(high - low, LEAST_SWING);
  const middle = (high + low) / 2;
  const length = days[last]! - days[0]! || 1;
  return {
    xs: days.map((day) => round(((day - days[0]!) / length) * 100)),
    ys: values.map((value) => round(50 - ((value - middle) / span) * 100)),
  };
}

export interface Dot {
  company: Company;
  x: number;
  y: number;
}
/** Dots of one size along a line, each as near to the line as the others leave room for. */
export function swarm(companies: readonly Company[], radius: number, gap: number, x: (pct: number) => number): Dot[] {
  const dots: Dot[] = [];
  const clear = (2 * radius + gap) ** 2;
  for (const company of companies) {
    const at = x(company.pct);
    for (let turn = 0; ; turn += 1) {
      const y = ((turn % 2 ? 1 : -1) * Math.ceil(turn / 2) * radius) / 6;
      if (dots.every((dot) => (dot.x - at) ** 2 + (dot.y - y) ** 2 >= clear)) {
        dots.push({ company, x: round(at), y: round(y) });
        break;
      }
    }
  }
  return dots;
}

/** Moves labels apart, each as little as it can, within `low` and `high`. */
export function spread(places: readonly number[], gap: number, low: number, high: number): number[] {
  const order = places.map((_, index) => index).sort((a, b) => places[a]! - places[b]!);
  const out = [...places];
  const room = Math.min(gap, (high - low) / Math.max(1, places.length - 1));
  for (let pass = 0; pass < 200; pass += 1) {
    let moved = false;
    order.forEach((index, place) => {
      const above = order[place - 1];
      if (above === undefined) return;
      const short = room - (out[index]! - out[above]!);
      if (short <= 0.01) return;
      moved = true;
      out[index] += short / 2;
      out[above] -= short / 2;
    });
    if (!moved) break;
  }
  const [first, last] = [out[order[0]!] ?? low, out[order.at(-1)!] ?? high];
  const shift = Math.max(0, low - first) - Math.max(0, last - high);
  return out.map((place) => round(place + shift));
}
