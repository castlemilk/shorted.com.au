import { niceTicks, tickDecimals } from "~/@/components/uplift/chart/scale";
import { placeLabels, type DotLabel } from "./scatter";

export interface ShortsPriceItem {
  code: string;
  name: string;
  /** Change in short interest, percentage points. */
  x: number;
  /** Change in price, percent. */
  y: number;
  /** Short interest, which sets the dot's area. */
  size: number;
}

export interface PlacedDot extends ShortsPriceItem {
  cx: number;
  cy: number;
  r: number;
  /** Shorts and the price both rose. */
  marked: boolean;
  /** Where the code is written, when it covers nothing. */
  label?: DotLabel;
}

interface Axis {
  ticks: number[];
  decimals: number;
  at: (value: number) => number;
}

export const SCATTER_PAD = { top: 12, right: 12, bottom: 30, left: 52 };

const round = (value: number) => Math.round(value * 10) / 10;

/** An axis with zero always in view and some air at both ends. */
function axis(values: readonly number[], from: number, to: number): Axis {
  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const air = (high - low || 1) * 0.08;
  const [start, end] = [low - air, high + air];
  const ticks = niceTicks(start, end, 5);
  return {
    ticks,
    decimals: tickDecimals(ticks),
    at: (value) => round(from + ((value - start) / (end - start)) * (to - from)),
  };
}

/** Dots on the two axes, the marked ones first so that their codes are the ones that fit. */
export function placeShortsPrice(
  items: readonly ShortsPriceItem[],
  { width, height }: { width: number; height: number },
): { dots: PlacedDot[]; x: Axis; y: Axis } {
  const x = axis(items.map((item) => item.x), SCATTER_PAD.left, width - SCATTER_PAD.right);
  const y = axis(items.map((item) => item.y), height - SCATTER_PAD.bottom, SCATTER_PAD.top);
  const largest = Math.max(...items.map(({ size }) => size), 1);
  const dots = items
    .map((item) => ({
      ...item,
      cx: x.at(item.x),
      cy: y.at(item.y),
      r: round(4 + 8 * Math.sqrt(Math.max(0, item.size) / largest)),
      marked: item.x > 0 && item.y > 0,
    }))
    .sort((a, b) => Number(b.marked) - Number(a.marked) || b.size - a.size);
  const labels = placeLabels(
    dots.map(({ cx, cy, r, code }) => ({ x: cx, y: cy, r, text: code })),
    dots.map((_, index) => index),
    { left: SCATTER_PAD.left, right: width, top: 0, bottom: height - SCATTER_PAD.bottom },
    dots.length,
  );
  const byDot = new Map(labels.map((label) => [label.dot, label]));
  return { dots: dots.map((dot, index) => ({ ...dot, label: byDot.get(index) })), x, y };
}
