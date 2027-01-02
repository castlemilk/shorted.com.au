import { FLOW_KINDS, type FlowKind, type FlowStake, type OwnershipFlowData } from "./ownership-flow";

/**
 * The ownership flow chart's drawing, worked out without a page: which names stand in each
 * column, how tall each box must be for its words, and the streams between them.
 *
 * One scale holds for every column: a stream is as thick as its money. A box is at least as
 * tall as its words need, so a name can be read and pressed however thin its stream is.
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
/** The id of the box that holds whatever a column has no room for. */
export const REST = "rest";

export interface Mix {
  kind: FlowKind;
  y: number;
  height: number;
}
export interface FlowBox {
  key: string;
  column: number;
  id: string;
  /** The name on the lines it is drawn on. */
  lines: string[];
  /** The whole name, for a reader and where the lines are cut. */
  name: string;
  figure: string;
  /** Name and figure on one line, or the figure below the name. */
  inline: boolean;
  value: number;
  stakes: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** What the box is made of, top to bottom: the bar on its edge. */
  mix: Mix[];
  /** The type that holds nearly half of it or more, which tints it. */
  lead: FlowKind | null;
  /** Another choice in a column where one is made: it has no stream. */
  aside: boolean;
}
export interface FlowStream {
  from: string;
  to: string;
  gap: number;
  kind: FlowKind;
  path: string;
}
export interface FlowDrawing {
  width: number;
  height: number;
  boxes: FlowBox[];
  streams: FlowStream[];
  columns: { column: Column; x: number; width: number }[];
}

/** The width a piece of text takes, in pixels. */
export type Ruler = (text: string) => number;

/** The room beside the words in a box, and in one of a phone's pair. people.css sets the same. */
export const PAD = { left: 16, right: 10 };
export const PAD_PAIR = { left: 12, right: 6 };
/** The least between a name and its figure on one line. */
const APART = 12;
const LINE = 18;
const SMALLEST = 30;
const STACK_PAD = 9;
const LEAD_SHARE = 0.42;
/** The most that boxes of one column stand apart. */
const SPREAD = 20;

/** More than any name on the register needs in the narrowest box. */
const MOST_LINES = 4;

/** Splits a name over at most four lines. A word wider than the box is broken, at a capital where it has one. */
export function wrap(name: string, room: number, ruler: Ruler): string[] {
  const lines: string[] = [];
  let line = "";
  const words = name.split(/\s+/).flatMap((word) => (ruler(word) > room ? word.split(/(?<=[a-z])(?=[A-Z])/) : word));
  const broken = words.flatMap((word) => {
    const parts: string[] = [];
    let part = "";
    for (const letter of word) {
      if (part && ruler(`${part}${letter}-`) > room && ruler(word) > room) {
        parts.push(`${part}-`);
        part = "";
      }
      part += letter;
    }
    return [...parts, part];
  });
  for (const word of broken) {
    const longer = line ? `${line} ${word}` : word;
    if (line && ruler(longer) > room) {
      lines.push(line);
      line = word;
    } else line = longer;
  }
  lines.push(line);
  if (lines.length <= MOST_LINES) return lines;
  let last = lines.slice(MOST_LINES - 1).join(" ");
  while (last && ruler(`${last}…`) > room) last = last.slice(0, -1).trimEnd();
  return [...lines.slice(0, MOST_LINES - 1), `${last}…`];
}

/** How a box holds its words at a width, and the height that takes. */
export function fit(name: string, figure: string, width: number, ruler: Ruler, pad = PAD) {
  const room = width - pad.left - pad.right;
  // Figures are set with digits of one width, and a 1 measured by itself is narrower than that.
  const figureWide = figure ? APART + ruler(figure.replace(/\d/g, "0")) : 0;
  if (ruler(name) + figureWide <= room) {
    return { lines: [name], inline: true, height: SMALLEST };
  }
  const lines = wrap(name, room, ruler);
  return { lines, inline: false, height: (lines.length + (figure ? 1 : 0)) * LINE + STACK_PAD * 2 };
}
/** From here up a box has room for its figure under its name. */
const TALL = 2 * LINE + STACK_PAD * 2 + 4;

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

interface Entry {
  id: string;
  name: string;
  value: number;
  stakes: number;
  members: FlowStake[];
  aside: boolean;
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

export function drawFlow(data: OwnershipFlowData, picks: Picks, options: DrawOptions): FlowDrawing {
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
      stakes: members.length,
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
        return { id, name: column === "kind" ? kindName(id as FlowKind) : data.holders[Number(id)]!.name, value: 0, stakes: 0, members: [], aside: true };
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
      const what = column === "industry" ? "other industries" : "others";
      entries.push({
        id: REST,
        name: `${left.length} ${what}`,
        value: left.reduce((sum, one) => sum + one.value, 0),
        stakes: members.length,
        members,
        aside: false,
      });
    }
    return { entries, folded: new Set(left.map(({ id }) => id)) };
  };
  const stacks = columns.map(entriesOf);
  const placeOf = (stake: FlowStake, at: number) => {
    const id = idIn(data, stake, columns[at]!);
    return `${at}|${stacks[at]!.folded.has(id) ? REST : id}`;
  };

  // The boxes are as wide as leaves the streams room to bend.
  const bend = !narrow ? 48 : options.width < 340 ? 24 : 44;
  const width = Math.floor(Math.min(narrow ? 260 : 226, (options.width - bend * (columns.length - 1)) / columns.length));
  const step = columns.length > 1 ? (options.width - width) / (columns.length - 1) : 0;
  const gap = narrow ? 5 : 6;

  const words = stacks.map(({ entries }) =>
    entries.map((one) => fit(one.name, one.aside ? "" : figureOf(one.value, measure), width, ruler, narrow ? PAD_PAIR : PAD)),
  );
  const least = Math.max(...words.map((column) => column.reduce((sum, one) => sum + one.height + gap, -gap)));
  const height = Math.round(Math.max(narrow ? 480 : 640, least + (narrow ? 150 : 260)));
  const taken = (k: number) =>
    Math.max(
      ...stacks.map(({ entries }, at) =>
        entries.reduce((sum, one, i) => sum + Math.max(words[at]![i]!.height, one.value * k) + gap, -gap),
      ),
    );
  const total = live.reduce((sum, one) => sum + valueOf(one, measure), 0) || 1;
  let [low, high] = [0, (height * 2) / total];
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    if (taken(middle) > height) high = middle;
    else low = middle;
  }
  const scale = low;

  const boxes: FlowBox[] = [];
  const byKey = new Map<string, FlowBox>();
  stacks.forEach(({ entries }, at) => {
    let y = 0;
    const heights = entries.map((one, i) => Math.round(Math.max(words[at]![i]!.height, one.value * scale)));
    // A column with room to spare stands further apart, so that the columns end near each other.
    const spare = (height - heights.reduce((sum, one) => sum + one, 0)) / Math.max(1, entries.length - 1);
    const apart = Math.max(gap, Math.min(SPREAD, Math.floor(spare)));
    entries.forEach((one, i) => {
      const held = words[at]![i]!;
      const tall = heights[i]!;
      const figure = one.aside ? "" : figureOf(one.value, measure);
      const box: FlowBox = {
        key: `${at}|${one.id}`,
        column: at,
        id: one.id,
        name: one.name,
        lines: held.lines,
        figure,
        inline: held.inline && tall < TALL,
        value: one.value,
        stakes: one.stakes,
        x: Math.round(at * step),
        y: Math.round(y),
        width,
        height: tall,
        mix: [],
        lead: null,
        aside: one.aside,
      };
      boxes.push(box);
      byKey.set(box.key, box);
      y += tall + apart;
    });
  });

  interface Link {
    from: FlowBox;
    to: FlowBox;
    kind: FlowKind;
    gap: number;
    value: number;
    out: number;
    into: number;
  }
  const links = new Map<string, Link>();
  for (const stake of live) {
    const { kind } = data.holders[stake[0]]!;
    for (let at = 0; at < columns.length - 1; at++) {
      const [from, to] = [placeOf(stake, at), placeOf(stake, at + 1)];
      const key = `${from}>${to}>${kind}`;
      const link = links.get(key);
      if (link) link.value += valueOf(stake, measure);
      else links.set(key, { from: byKey.get(from)!, to: byKey.get(to)!, kind, gap: at, value: valueOf(stake, measure), out: 0, into: 0 });
    }
  }
  const all = [...links.values()];
  const order = (kind: FlowKind) => FLOW_KINDS.indexOf(kind);
  for (const box of boxes) {
    if (box.aside) continue;
    const middle = box.y + box.height / 2;
    const sides = [
      { side: all.filter((link) => link.from === box), far: "to", place: "out" },
      { side: all.filter((link) => link.to === box), far: "from", place: "into" },
    ] as const;
    for (const { side, far, place } of sides) {
      side.sort((a, b) => a[far].y - b[far].y || order(a.kind) - order(b.kind));
      let y = middle - (box.value * scale) / 2;
      for (const link of side) {
        link[place] = y;
        y += link.value * scale;
      }
    }
    const [out, into] = [sides[0].side, sides[1].side];
    const shown = into.length > 0 ? into : out;
    for (const link of shown) {
      const y = (into.length > 0 ? link.into : link.out) - box.y;
      const last = box.mix.at(-1);
      // Neighbours of one type join, so that a thin stream never leaves a hairline.
      if (last?.kind === link.kind) last.height = y + link.value * scale - last.y;
      else box.mix.push({ kind: link.kind, y, height: link.value * scale });
    }
    const shares = new Map<FlowKind, number>();
    for (const link of shown) shares.set(link.kind, (shares.get(link.kind) ?? 0) + link.value);
    const [lead] = [...shares].sort((a, b) => b[1] - a[1]);
    if (lead && lead[1] / box.value >= LEAD_SHARE) box.lead = lead[0];
  }

  const streams = all
    .sort((a, b) => b.value - a.value)
    .map(
      (link): FlowStream => ({
        from: link.from.key,
        to: link.to.key,
        gap: link.gap,
        kind: link.kind,
        path: ribbon(link.from.x + width, link.out, link.to.x, link.into, link.value * scale),
      }),
    );
  return {
    width: options.width,
    height: Math.max(0, ...boxes.map((box) => box.y + box.height)),
    boxes,
    streams,
    columns: columns.map((column, at) => ({ column, x: Math.round(at * step), width })),
  };
}

/** A stream between two boxes. It runs on under both, so that a round corner never shows a notch. */
function ribbon(x0: number, a: number, x1: number, c: number, thick: number): string {
  const size = Math.max(thick, 1.2);
  const [top, end] = [a + thick / 2 - size / 2, c + thick / 2 - size / 2];
  const middle = (x0 + x1) / 2;
  const under = 8;
  const at = (value: number) => value.toFixed(1);
  return [
    `M${at(x0 - under)} ${at(top)}H${at(x0)}`,
    `C${at(middle)} ${at(top)} ${at(middle)} ${at(end)} ${at(x1)} ${at(end)}H${at(x1 + under)}`,
    `V${at(end + size)}H${at(x1)}`,
    `C${at(middle)} ${at(end + size)} ${at(middle)} ${at(top + size)} ${at(x0)} ${at(top + size)}H${at(x0 - under)}Z`,
  ].join("");
}
