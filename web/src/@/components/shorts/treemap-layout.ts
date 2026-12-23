/**
 * The short-interest treemap's geometry, as pure functions: a squarified
 * layout (Bruls, Huizing and van Wijk) of groups, then of the tiles inside
 * each group, and the rules for what a tile is big enough to print.
 *
 * No React and no DOM, so it is tested on its own and the component only
 * places boxes. Coordinates are CSS pixels from the top left of the map.
 */
import { directionOf } from "~/@/lib/format-figures";

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Placed<T> extends Rect {
  item: T;
}

/** One weighted input to `squarify`. Items with a value that is not a positive finite number are left out. */
export interface Weighted<T> {
  item: T;
  value: number;
}

const usable = (v: number) => Number.isFinite(v) && v > 0;

/**
 * Lay `items` out in `rect`, each with an area proportional to its value.
 *
 * Items are placed largest first; ties keep their input order, so the same
 * input always gives the same picture. Items whose value is zero, negative or
 * not finite get no tile. A rect with no area gives no tiles.
 */
export function squarify<T>(items: readonly Weighted<T>[], rect: Rect): Placed<T>[] {
  if (!(rect.w > 0) || !(rect.h > 0)) return [];
  const kept = items
    .map((entry, index) => ({ ...entry, index }))
    .filter((entry) => usable(entry.value))
    .sort((a, b) => b.value - a.value || a.index - b.index);
  if (kept.length === 0) return [];

  const total = kept.reduce((sum, entry) => sum + entry.value, 0);
  const scale = (rect.w * rect.h) / total;
  const areas = kept.map((entry) => ({ item: entry.item, a: entry.value * scale }));

  const out: Placed<T>[] = [];
  let { x, y, w, h } = rect;
  let i = 0;

  // The worst aspect ratio in a row of areas laid along a side of length `side`.
  const worst = (sum: number, min: number, max: number, side: number) =>
    Math.max((side * side * max) / (sum * sum), (sum * sum) / (side * side * min));

  while (i < areas.length) {
    const side = Math.min(w, h);
    let sum = areas[i]!.a;
    let min = sum;
    let max = sum;
    let end = i + 1;
    while (end < areas.length) {
      const next = areas[end]!.a;
      const nSum = sum + next;
      const nMin = Math.min(min, next);
      const nMax = Math.max(max, next);
      if (worst(nSum, nMin, nMax, side) > worst(sum, min, max, side)) break;
      sum = nSum;
      min = nMin;
      max = nMax;
      end++;
    }
    const last = end === areas.length;
    if (w >= h) {
      // A column down the left edge, as wide as the row's area needs.
      const cw = last ? w : sum / h;
      let cy = y;
      for (let k = i; k < end; k++) {
        const rh = k === end - 1 ? y + h - cy : areas[k]!.a / cw;
        out.push({ item: areas[k]!.item, x, y: cy, w: cw, h: rh });
        cy += rh;
      }
      x += cw;
      w -= cw;
    } else {
      // A row along the top edge.
      const rh = last ? h : sum / w;
      let cx = x;
      for (let k = i; k < end; k++) {
        const cwk = k === end - 1 ? x + w - cx : areas[k]!.a / rh;
        out.push({ item: areas[k]!.item, x: cx, y, w: cwk, h: rh });
        cx += cwk;
      }
      y += rh;
      h -= rh;
    }
    i = end;
  }
  return out;
}

export interface GroupLayout<G, T> extends Rect {
  group: G;
  /** Height of the label band at the top of the group; 0 when the group is too small to carry one. */
  header: number;
  /** The group's tiles, in map coordinates. */
  tiles: Placed<T>[];
}

export interface GroupInput<G, T> {
  group: G;
  items: readonly Weighted<T>[];
}

export interface GroupLayoutOptions {
  /** Label band height. Default 20. */
  header?: number;
  /** A group gets a label band only when it is at least this wide and tall. Default 72 x 60. */
  minHeaderWidth?: number;
  minHeaderHeight?: number;
}

/**
 * Two-level layout: the groups squarified by the sum of their items, then the
 * items squarified inside each group, under a label band when the group is
 * big enough for one. A group whose items sum to nothing is left out.
 */
export function layoutGroups<G, T>(
  groups: readonly GroupInput<G, T>[],
  rect: Rect,
  { header = 20, minHeaderWidth = 72, minHeaderHeight = 60 }: GroupLayoutOptions = {},
): GroupLayout<G, T>[] {
  const sums = groups.map((g) => ({
    item: g,
    value: g.items.reduce((s, entry) => s + (usable(entry.value) ? entry.value : 0), 0),
  }));
  return squarify(sums, rect).map((placed) => {
    const band = placed.w >= minHeaderWidth && placed.h >= minHeaderHeight ? header : 0;
    const tiles = squarify(placed.item.items, {
      x: placed.x,
      y: placed.y + band,
      w: placed.w,
      h: placed.h - band,
    });
    return { group: placed.item.group, x: placed.x, y: placed.y, w: placed.w, h: placed.h, header: band, tiles };
  });
}

/* ----------------------------------------------------------------------------
 * Colour steps
 * ------------------------------------------------------------------------- */

/** Where the change ramp steps, in percentage points (a change under the first is step 1). */
export const CHANGE_STEPS = [1, 3] as const;
/** Where the level ramp steps, in percent of issued capital. */
export const LEVEL_STEPS = [2, 4, 7, 10] as const;
/** Decimals a change is printed with on the map; flat is decided at this rounding. */
export const CHANGE_DECIMALS = 2;

export type ChangeStep =
  | { kind: "none" }
  | { kind: "flat" }
  | { kind: "rise" | "fall"; step: 1 | 2 | 3 };

/**
 * The change ramp step for a change in percentage points. null (no comparable
 * figure) is "none". Flat means the figure prints as 0.00, the same rule the
 * Delta uses, so a tile never shows "0.00" in a direction colour.
 */
export function changeStep(change: number | null | undefined): ChangeStep {
  if (change === null || change === undefined || !Number.isFinite(change)) return { kind: "none" };
  const direction = directionOf(change, CHANGE_DECIMALS);
  if (direction === "flat") return { kind: "flat" };
  const m = Math.abs(change);
  const step = m < CHANGE_STEPS[0] ? 1 : m < CHANGE_STEPS[1] ? 2 : 3;
  return { kind: direction === "up" ? "rise" : "fall", step };
}

/** The level ramp step (0 to 4) for a short interest figure. */
export function levelStep(si: number): 0 | 1 | 2 | 3 | 4 {
  for (let i = 0; i < LEVEL_STEPS.length; i++) if (si < LEVEL_STEPS[i]!) return i as 0 | 1 | 2 | 3;
  return 4;
}

/* ----------------------------------------------------------------------------
 * What a tile can print
 * ------------------------------------------------------------------------- */

/** IBM Plex Mono advances 0.6em a character; the tile's code adds 0.02em of tracking, and a pixel of slack covers rounding. */
const MONO_ADVANCE = 0.62;

export interface TileText {
  code: string;
  /** The short interest as printed, e.g. "12.3%". */
  si: string;
  /** The change as printed, or null when the tile carries no change line. */
  change: string | null;
}

/**
 * How much text a tile holds: nothing, the code, the code and the figure, or
 * all three. "large" prints the figure at 18px; "compact" sets every line at
 * 12px so mid-sized tiles still show their figures.
 */
export interface TileFit {
  show: 0 | 1 | 2 | 3;
  size: "compact" | "large";
}

const width = (text: string, px: number) => text.length * px * MONO_ADVANCE + 1;

/**
 * Decide what fits, in order: the code, then the short interest, then the
 * change. A line is printed only when it fits whole at its size inside the
 * tile's padding; nothing is clipped or shrunk below 12px.
 */
export function fitTile(w: number, h: number, text: TileText): TileFit {
  const large = fitAt(w, h, text, { pad: 8, line: 16, figure: 18, figureLine: 24, gap: 4 });
  if (large.show >= (text.change === null ? 2 : 3)) return { show: large.show, size: "large" };
  const compact = fitAt(w, h, text, { pad: 6, line: 16, figure: 12, figureLine: 16, gap: 0 });
  return { show: compact.show, size: "compact" };
}

function fitAt(
  w: number,
  h: number,
  text: TileText,
  m: { pad: number; line: number; figure: number; figureLine: number; gap: number },
): { show: TileFit["show"] } {
  const innerW = w - 2 * m.pad;
  const innerH = h - 2 * m.pad;
  if (innerW < width(text.code, 12) || innerH < m.line) return { show: 0 };
  if (innerW < width(text.si, m.figure) || innerH < m.line + m.gap + m.figureLine) return { show: 1 };
  if (text.change === null) return { show: 2 };
  if (innerW < width(text.change, 12) || innerH < m.line + m.gap + m.figureLine + m.line) return { show: 2 };
  return { show: 3 };
}
