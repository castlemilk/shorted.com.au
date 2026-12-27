import type { WidgetConfig } from "~/@/types/dashboard";

type Box = Pick<WidgetConfig["layout"], "x" | "y" | "w" | "h">;

/** The columns of the grid that a dashboard is saved for (dashboard-grid.tsx, `lg`). */
const COLUMNS = 12;

const touch = (a: Box, b: Box) =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** The highest free place for a new widget, leftmost first; under all the others when none is free. */
export function freePlace(
  placed: readonly Box[],
  { w, h }: Pick<Box, "w" | "h">,
): Pick<Box, "x" | "y"> {
  const bottom = placed.reduce((lowest, box) => Math.max(lowest, box.y + box.h), 0);
  for (let y = 0; y < bottom; y++) {
    for (let x = 0; x + w <= COLUMNS; x++) {
      if (!placed.some((box) => touch(box, { x, y, w, h }))) return { x, y };
    }
  }
  return { x: 0, y: bottom };
}
