import { REST, joinLinks, layoutFlow, type FlowLayout, type FlowLink, type FlowNode, type Ruler } from "./flow-layout";
import { FLOW_KINDS, type FlowKind, type FlowStake, type OwnershipFlowData } from "./ownership-flow";

/**
 * The ownership flow chart, worked out without a page: which names stand in each column for what
 * is chosen, and the money between them. `flow-layout.ts` draws it.
 */

export type Measure = "value" | "count";
/** What is chosen, by column. The type is always set with a holder. */
export interface Picks {
  kind?: FlowKind;
  holder?: number;
  industry?: number;
  code?: string;
}
export const COLUMNS = ["kind", "holder", "industry", "code"] as const;
export type Column = (typeof COLUMNS)[number];
export const COLUMN_TITLES: Record<Column, string> = {
  kind: "Type of holder",
  holder: "Holder",
  industry: "Industry",
  code: "Company",
};

const valueOf = (stake: FlowStake, measure: Measure) => (measure === "value" ? stake[5] : 1);

/** `$359.8B`, `$863M`, `$2.4M`, from millions. */
export function money(inMillions: number): string {
  if (inMillions >= 999.5) return `$${(inMillions / 1000).toFixed(1)}B`;
  return `$${inMillions < 9.95 ? inMillions.toFixed(1) : Math.round(inMillions)}M`;
}
export const figureOf = (total: number, measure: Measure) =>
  measure === "value" ? money(total) : total.toLocaleString("en-AU");

/** The stakes that pass every choice, or every choice but one column's. */
export function chosen(data: OwnershipFlowData, picks: Picks, except?: Column): FlowStake[] {
  return data.stakes.filter(
    ([holder, code, , industry]) =>
      (except === "kind" || picks.kind === undefined || data.holders[holder]!.kind === picks.kind) &&
      (except === "holder" || picks.holder === undefined || holder === picks.holder) &&
      (except === "industry" || picks.industry === undefined || industry === picks.industry) &&
      (except === "code" || picks.code === undefined || code === picks.code),
  );
}

/** Chooses a name, or lets it go when it was the choice. Later choices stay only while they hold. */
export function choose(data: OwnershipFlowData, picks: Picks, column: Column, id: string): Picks {
  const next: Picks = { ...picks };
  if (column === "kind") {
    const kind = id as FlowKind;
    const same = picks.kind === kind && picks.holder === undefined;
    next.kind = same ? undefined : kind;
    next.holder = undefined;
  } else if (column === "holder") {
    const holder = Number(id);
    const same = picks.holder === holder;
    next.holder = same ? undefined : holder;
    if (!same) next.kind = data.holders[holder]!.kind;
  } else if (column === "industry") next.industry = picks.industry === Number(id) ? undefined : Number(id);
  else next.code = picks.code === id ? undefined : id;
  // The choice just made wins: what no longer goes with it is dropped.
  for (const other of ["code", "industry", "holder", "kind"] as const) {
    if (chosen(data, next).length > 0) break;
    if (other !== column && !(column === "holder" && other === "kind")) next[other] = undefined;
  }
  return next;
}

/** One step back: the last choice along the chart is let go. */
export function back(picks: Picks): Picks {
  const last = [...COLUMNS].reverse().find((column) => picks[column] !== undefined);
  return last ? { ...picks, [last]: undefined } : picks;
}
export const hasPicks = (picks: Picks) => COLUMNS.some((column) => picks[column] !== undefined);

interface Entry extends FlowNode {
  members: FlowStake[];
}

const idIn = (data: OwnershipFlowData, stake: FlowStake, column: Column): string =>
  column === "kind" ? data.holders[stake[0]]!.kind : column === "code" ? stake[1] : String(column === "holder" ? stake[0] : stake[3]);

function groupBy(data: OwnershipFlowData, stakes: readonly FlowStake[], column: Column, measure: Measure) {
  const found = new Map<string, FlowStake[]>();
  for (const stake of stakes) {
    const id = idIn(data, stake, column);
    const list = found.get(id);
    if (list) list.push(stake);
    else found.set(id, [stake]);
  }
  return [...found]
    .map(([id, members]) => ({ id, members, value: members.reduce((sum, one) => sum + valueOf(one, measure), 0) }))
    .sort((a, b) => b.value - a.value || (a.id < b.id ? -1 : 1));
}

export interface DrawOptions {
  width: number;
  measure: Measure;
  ruler: Ruler;
  kindName: (kind: FlowKind) => string;
  /** The columns drawn: all four, or a pair on a phone. */
  columns?: readonly Column[];
}

export function drawFlow(data: OwnershipFlowData, picks: Picks, options: DrawOptions): FlowLayout {
  const { measure, ruler, kindName } = options;
  const columns = options.columns ?? COLUMNS;
  const narrow = columns.length < COLUMNS.length;
  const live = chosen(data, picks);
  const room = { industry: 8, code: hasPicks(picks) || narrow ? 10 : 11 };

  const nameOf = (column: Column, id: string, first: FlowStake) =>
    column === "kind"
      ? kindName(id as FlowKind)
      : column === "holder"
        ? data.holders[Number(id)]!.name
        : column === "industry"
          ? data.industries[Number(id)]!
          : first[2];

  const industryRank = new Map(groupBy(data, live, "industry", measure).map(({ id }, index) => [id, index]));
  const entriesOf = (column: Column): { entries: Entry[]; folded: ReadonlySet<string> } => {
    const groups = groupBy(data, live, column, measure);
    const entry = ({ id, members, value }: (typeof groups)[number]): Entry => ({
      id,
      name: nameOf(column, id, members[0]!),
      value,
      figure: figureOf(value, measure),
      count: members.length,
      members,
      aside: false,
    });
    if (column === "kind" || column === "holder") {
      // Every type and holder stays in its place, so that another can be chosen from here.
      const all = column === "kind" ? FLOW_KINDS.filter((kind) => data.holders.some((one) => one.kind === kind)) : data.holders.map((_, index) => String(index));
      const entries = all.flatMap((id) => {
        const group = groups.find((one) => one.id === id);
        if (group) return entry(group);
        if (narrow && columns.indexOf(column) > 0) return [];
        return { id, name: column === "kind" ? kindName(id as FlowKind) : data.holders[Number(id)]!.name, figure: "", value: 0, count: 0, members: [], aside: true };
      });
      return { entries, folded: new Set() };
    }
    const most = room[column];
    const kept = groups.length <= most + 1 ? groups : groups.slice(0, most);
    const left = groups.slice(kept.length);
    const entries = kept.map(entry);
    if (column === "code") {
      // Companies stand in their industry's order, so that streams cross less.
      const rank = ({ members }: Entry) => industryRank.get(String(members[0]![3])) ?? 99;
      entries.sort((a, b) => rank(a) - rank(b) || b.value - a.value);
    }
    if (left.length > 0) {
      const members = left.flatMap((one) => one.members);
      const value = left.reduce((sum, one) => sum + one.value, 0);
      const what = column === "industry" ? "other industries" : "others";
      entries.push({
        id: REST,
        name: `${left.length} ${what}`,
        value,
        figure: figureOf(value, measure),
        count: members.length,
        members,
        aside: false,
      });
    }
    return { entries, folded: new Set(left.map(({ id }) => id)) };
  };
  const stacks = columns.map(entriesOf);
  const placeOf = (stake: FlowStake, at: number) => {
    const id = idIn(data, stake, columns[at]!);
    return stacks[at]!.folded.has(id) ? REST : id;
  };


  const links = live.flatMap((stake) =>
    columns.slice(1).map((_, gap): FlowLink => {
      // A hue grows lighter with every column it passes.
      const at = COLUMNS.indexOf(columns[gap]!);
      return {
        gap,
        from: placeOf(stake, gap),
        to: placeOf(stake, gap + 1),
        kind: data.holders[stake[0]]!.kind,
        shade: [at * 33, (at + 1) * 33],
        value: valueOf(stake, measure),
      };
    }),
  );
  return layoutFlow(
    stacks.map(({ entries }) => entries),
    joinLinks(links),
    {
      width: options.width,
      ruler,
      kinds: FLOW_KINDS,
      pair: narrow,
      height: narrow ? 480 : 640,
      spare: narrow ? 150 : 260,
      widest: narrow ? 260 : undefined,
    },
  );
}
