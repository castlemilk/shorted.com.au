/** Which dots of a scatter chart can carry their name, and where. Plain, so it is tested alone. */

export interface Dot {
  x: number;
  y: number;
  r: number;
  text: string;
}

export interface DotLabel {
  /** The dot's index in the list. */
  dot: number;
  x: number;
  y: number;
  anchor: "start" | "end" | "middle";
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const CHAR = 7.2;
const LINE = 13;

const meets = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/**
 * Names dots in the order of `wanted`, up to `most`. A name goes right of its dot, else left,
 * above or below; one that would cover a dot, another name or the edge is left out.
 */
export function placeLabels(
  dots: readonly Dot[],
  wanted: readonly number[],
  frame: Box,
  most: number,
): DotLabel[] {
  const taken: Box[] = dots.map(({ x, y, r }) => ({
    left: x - r,
    right: x + r,
    top: y - r,
    bottom: y + r,
  }));
  const placed: DotLabel[] = [];
  for (const index of wanted) {
    if (placed.length >= most) break;
    const dot = dots[index];
    if (!dot) continue;
    const { x, y, r } = dot;
    const width = dot.text.length * CHAR;
    const beside = { top: y - LINE / 2, bottom: y + LINE / 2 };
    const centred = { left: x - width / 2, right: x + width / 2 };
    const options: { box: Box; label: Omit<DotLabel, "dot"> }[] = [
      {
        box: { left: x + r + 4, right: x + r + 4 + width, ...beside },
        label: { x: x + r + 5, y: y + 4, anchor: "start" },
      },
      {
        box: { left: x - r - 4 - width, right: x - r - 4, ...beside },
        label: { x: x - r - 5, y: y + 4, anchor: "end" },
      },
      {
        box: { ...centred, top: y - r - 2 - LINE, bottom: y - r - 2 },
        label: { x, y: y - r - 5, anchor: "middle" },
      },
      {
        box: { ...centred, top: y + r + 2, bottom: y + r + 2 + LINE },
        label: { x, y: y + r + 13, anchor: "middle" },
      },
    ];
    const free = options.find(
      ({ box }) =>
        box.left >= frame.left &&
        box.right <= frame.right &&
        box.top >= frame.top &&
        box.bottom <= frame.bottom &&
        !taken.some((other) => meets(box, other)),
    );
    if (!free) continue;
    taken.push(free.box);
    placed.push({ dot: index, ...free.label });
  }
  return placed;
}

/** The dot nearest a point, or -1 when none is within `reach`. */
export function nearestDot(
  dots: readonly Pick<Dot, "x" | "y">[],
  x: number,
  y: number,
  reach: number,
): number {
  let found = -1;
  let best = reach;
  dots.forEach((dot, index) => {
    const away = Math.hypot(dot.x - x, dot.y - y);
    if (away <= best) {
      best = away;
      found = index;
    }
  });
  return found;
}
