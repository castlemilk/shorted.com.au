import { joinLinks, layoutFlow, type FlowLayout, type FlowLink, type FlowNode, type Ruler } from "./flow-layout";

/** The hundred most shorted companies, from the level each was at then to the level it is at now. */

/** The levels, heaviest first: each holds what is at or above its figure and under the one before. */
export const LEVELS = [
  { id: "0", from: 10, name: "10% or more" },
  { id: "1", from: 7.5, name: "7.5 to 10%" },
  { id: "2", from: 5, name: "5 to 7.5%" },
  { id: "3", from: 2.5, name: "2.5 to 5%" },
  { id: "4", from: 0, name: "Under 2.5%" },
] as const;
/** Not in the earlier report. */
export const NO_FIGURE = "none";
export const LEVEL_PERIODS = [
  { value: "1m", label: "1M", months: 1, ago: "a month ago" },
  { value: "3m", label: "3M", months: 3, ago: "three months ago" },
  { value: "6m", label: "6M", months: 6, ago: "six months ago" },
  { value: "1y", label: "1Y", months: 12, ago: "a year ago" },
] as const;
export type LevelPeriod = (typeof LEVEL_PERIODS)[number]["value"];
export const MOST_SHORTED = 100;

/**
 * A company now and then: its percent at each earlier report, in the order of `dates`, null where
 * it had none. `like` is false where its shares on issue changed by more than a tenth between
 * the two, so that the change in percent says nothing of the shorting.
 */
export interface LevelRow {
  code: string;
  name: string;
  now: number;
  then: { pct: number | null; like: boolean }[];
}
export interface ShortLevels {
  asOf: string;
  /** The day of each period's report, in the order of LEVEL_PERIODS. */
  dates: string[];
  rows: LevelRow[];
}

export const levelOf = (pct: number | null): string => (pct === null ? NO_FIGURE : LEVELS.find(({ from }) => pct >= from)!.id);
export const levelName = (id: string) => LEVELS.find((level) => level.id === id)?.name ?? "No figure";

/** What is chosen: a level then, a level now, or both. */
export interface LevelPicks {
  then?: string;
  now?: string;
}
export const SIDES = ["then", "now"] as const;

export const rowsIn = ({ rows }: ShortLevels, at: number, picks: LevelPicks): LevelRow[] =>
  rows.filter((row) => (picks.then === undefined || levelOf(row.then[at]!.pct) === picks.then) && (picks.now === undefined || levelOf(row.now) === picks.now));

/** The companies at the heaviest level that were at another then. One with no figure then may have been there. */
export const newcomers = ({ rows }: ShortLevels, at: number): LevelRow[] =>
  rows.filter((row) => levelOf(row.now) === LEVELS[0].id && ![LEVELS[0].id, NO_FIGURE].includes(levelOf(row.then[at]!.pct)));

/** Chooses a level, or lets it go. The other side is let go where nothing runs between the two. */
export function pickLevel(data: ShortLevels, at: number, picks: LevelPicks, side: (typeof SIDES)[number], id: string): LevelPicks {
  if (picks[side] === id) return { ...picks, [side]: undefined };
  const next = { ...picks, [side]: id };
  return rowsIn(data, at, next).length > 0 ? next : { [side]: id };
}

/** The colours, lightest shorting last. No red or green of a change: these are levels. */
export const LEVEL_KINDS = [...LEVELS.map(({ id }) => `level-${id}`), `level-${NO_FIGURE}`];

export function drawLevels(
  data: ShortLevels,
  at: number,
  picks: LevelPicks,
  { width, ruler, pair }: { width: number; ruler: Ruler; pair?: boolean },
): FlowLayout {
  const live = rowsIn(data, at, picks);
  const nodesOf = (side: (typeof SIDES)[number]): FlowNode[] => {
    const level = (row: LevelRow) => levelOf(side === "then" ? row.then[at]!.pct : row.now);
    return [...LEVELS.map(({ id }) => id), NO_FIGURE].flatMap((id) => {
      // A level that is empty while nothing is chosen has no place to keep.
      if (!data.rows.some((row) => level(row) === id)) return [];
      const count = live.filter((row) => level(row) === id).length;
      const figure = count === 0 ? "" : pair ? String(count) : `${count} ${count === 1 ? "company" : "companies"}`;
      return [{ id, name: levelName(id), figure, value: count, count, aside: count === 0, kind: `level-${id}` }];
    });
  };
  const links = live.map(
    (row): FlowLink => ({
      gap: 0,
      from: levelOf(row.then[at]!.pct),
      to: levelOf(row.now),
      kind: `level-${levelOf(row.then[at]!.pct)}`,
      into: `level-${levelOf(row.now)}`,
      shade: [0, 0],
      value: 1,
    }),
  );
  return layoutFlow([nodesOf("then"), nodesOf("now")], joinLinks(links), {
    width,
    ruler,
    kinds: LEVEL_KINDS,
    pair,
    height: pair ? 470 : 560,
    spare: 120,
    widest: 232,
    bend: pair ? Math.max(44, width * 0.18) : undefined,
  });
}
