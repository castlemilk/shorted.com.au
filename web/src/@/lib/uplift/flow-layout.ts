/**
 * Draws any flow: names in columns, and streams between them. It knows nothing of what flows, so
 * the ownership chart, a company's register, its accounts and the levels of shorting share it.
 *
 * One scale holds for every column: a stream is as thick as what it carries. A box is at least as
 * tall as its words need, so a name can be read and pressed however thin its stream is.
 */

/** The id of the box that holds whatever a column has no room for. */
export const REST = "rest";

/** A name in a column. */
export interface FlowNode {
  id: string;
  name: string;
  figure: string;
  value: number;
  /** How many things the box stands for, for a reader. */
  count: number;
  /** Another choice in a column where one is made, or something counted elsewhere: it has no stream. */
  aside?: boolean;
  /** The colour it wears, where that is not what most of it is made of. */
  kind?: string;
  /** Drawn with a broken edge: see the chart's key. */
  broken?: boolean;
}
/** What runs from a name in one column to a name in the next. */
export interface FlowLink {
  gap: number;
  from: string;
  to: string;
  /** Its colour, and the colour it ends as where that is another. */
  kind: string;
  into?: string;
  /** How far each end is towards the colour's light side, in percent. */
  shade: readonly [number, number];
  value: number;
}
export interface Mix {
  kind: string;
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
  count: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** What the box is made of, top to bottom: the bar on its edge. */
  mix: Mix[];
  /** The colour that holds nearly half of it or more, which tints it. */
  lead: string | null;
  aside: boolean;
  broken: boolean;
}
export interface FlowStream {
  from: string;
  to: string;
  gap: number;
  kind: string;
  into: string;
  shade: readonly [number, number];
  path: string;
}
export interface FlowLayout {
  width: number;
  height: number;
  boxes: FlowBox[];
  streams: FlowStream[];
  columns: { x: number; width: number }[];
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

export interface LayoutOptions {
  width: number;
  ruler: Ruler;
  /** The colours, in the order they stack. */
  kinds: readonly string[];
  /** Two columns of a wider chart, as a phone shows it. */
  pair?: boolean;
  /** The height to aim for, and how much more than its words the chart may take. */
  height: number;
  spare: number;
  /** The least a stream has to bend in. */
  bend?: number;
  /** The widest a box grows. */
  widest?: number;
}

export function layoutFlow(columns: readonly (readonly FlowNode[])[], links: readonly FlowLink[], options: LayoutOptions): FlowLayout {
  const { ruler, kinds, pair = false } = options;
  // The boxes are as wide as leaves the streams room to bend.
  const bend = options.bend ?? (!pair ? 48 : options.width < 340 ? 24 : 44);
  const width = Math.floor(Math.min(options.widest ?? 226, (options.width - bend * (columns.length - 1)) / columns.length));
  const step = columns.length > 1 ? (options.width - width) / (columns.length - 1) : 0;
  const gap = pair ? 5 : 6;

  const words = columns.map((nodes) => nodes.map((one) => fit(one.name, one.figure, width, ruler, pair ? PAD_PAIR : PAD)));
  const least = Math.max(...words.map((column) => column.reduce((sum, one) => sum + one.height + gap, -gap)));
  const height = Math.round(Math.max(options.height, least + options.spare));
  const taken = (k: number) =>
    Math.max(
      ...columns.map((nodes, at) => nodes.reduce((sum, one, i) => sum + Math.max(words[at]![i]!.height, one.aside ? 0 : one.value * k) + gap, -gap)),
    );
  const total = Math.max(...columns.map((nodes) => nodes.reduce((sum, one) => sum + (one.aside ? 0 : one.value), 0))) || 1;
  let [low, high] = [0, (height * 2) / total];
  for (let i = 0; i < 60; i++) {
    const middle = (low + high) / 2;
    if (taken(middle) > height) high = middle;
    else low = middle;
  }
  const scale = low;

  const boxes: FlowBox[] = [];
  const byKey = new Map<string, FlowBox>();
  columns.forEach((nodes, at) => {
    let y = 0;
    const heights = nodes.map((one, i) => Math.round(Math.max(words[at]![i]!.height, one.aside ? 0 : one.value * scale)));
    // A column with room to spare stands further apart, so that the columns end near each other.
    const room = (height - heights.reduce((sum, one) => sum + one, 0)) / Math.max(1, nodes.length - 1);
    const apart = Math.max(gap, Math.min(SPREAD, Math.floor(room)));
    nodes.forEach((one, i) => {
      const held = words[at]![i]!;
      const tall = heights[i]!;
      const box: FlowBox = {
        key: `${at}|${one.id}`,
        column: at,
        id: one.id,
        name: one.name,
        lines: held.lines,
        figure: one.figure,
        inline: held.inline && tall < TALL,
        value: one.value,
        count: one.count,
        x: Math.round(at * step),
        y: Math.round(y),
        width,
        height: tall,
        mix: [],
        lead: null,
        aside: one.aside ?? false,
        broken: one.broken ?? false,
      };
      boxes.push(box);
      byKey.set(box.key, box);
      y += tall + apart;
    });
  });

  const all = links.map((link) => ({
    ...link,
    left: byKey.get(`${link.gap}|${link.from}`)!,
    right: byKey.get(`${link.gap + 1}|${link.to}`)!,
    out: 0,
    come: 0,
  }));
  const worn = new Map<string, string | undefined>(columns.flatMap((nodes, at) => nodes.map(({ id, kind }) => [`${at}|${id}`, kind] as const)));
  const order = (kind: string) => kinds.indexOf(kind);
  for (const box of boxes) {
    if (box.aside) continue;
    const middle = box.y + box.height / 2;
    const sides = [
      { side: all.filter((link) => link.left === box), far: "right", place: "out" },
      { side: all.filter((link) => link.right === box), far: "left", place: "come" },
    ] as const;
    for (const { side, far, place } of sides) {
      side.sort((a, b) => a[far].y - b[far].y || order(a.kind) - order(b.kind));
      let y = middle - (box.value * scale) / 2;
      for (const link of side) {
        link[place] = y;
        y += link.value * scale;
      }
    }
    const [out, come] = [sides[0].side, sides[1].side];
    const shown = come.length > 0 ? come.map((link) => ({ kind: link.into ?? link.kind, at: link.come, value: link.value })) : out.map((link) => ({ kind: link.kind, at: link.out, value: link.value }));
    for (const { kind, at, value } of shown) {
      const y = at - box.y;
      const last = box.mix.at(-1);
      // Neighbours of one colour join, so that a thin stream never leaves a hairline.
      if (last?.kind === kind) last.height = y + value * scale - last.y;
      else box.mix.push({ kind, y, height: value * scale });
    }
    const shares = new Map<string, number>();
    for (const { kind, value } of shown) shares.set(kind, (shares.get(kind) ?? 0) + value);
    const [lead] = [...shares].sort((a, b) => b[1] - a[1]);
    box.lead = worn.get(box.key) ?? (lead && lead[1] / box.value >= LEAD_SHARE ? lead[0] : null);
  }

  return {
    width: options.width,
    height: Math.max(0, ...boxes.map((box) => box.y + box.height)),
    boxes,
    streams: all
      .sort((a, b) => b.value - a.value)
      .map((link) => ({
        from: link.left.key,
        to: link.right.key,
        gap: link.gap,
        kind: link.kind,
        into: link.into ?? link.kind,
        shade: link.shade,
        path: ribbon(link.left.x + width, link.out, link.right.x, link.come, link.value * scale),
      })),
    columns: columns.map((_, at) => ({ x: Math.round(at * step), width })),
  };
}

/** Adds to the stream that already runs between the same two names in the same colour. */
export function joinLinks(links: readonly FlowLink[]): FlowLink[] {
  const found = new Map<string, FlowLink>();
  for (const link of links) {
    const key = [link.gap, link.from, link.to, link.kind, link.into].join("|");
    const same = found.get(key);
    if (same) same.value += link.value;
    else found.set(key, { ...link });
  }
  return [...found.values()];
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

const WORDS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
/** A count that opens a sentence, in words up to ten. */
export const inWords = (count: number) => WORDS[count] ?? String(count);
