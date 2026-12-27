import type { PointerEvent } from "react";

/**
 * The handlers that read a chart at the pointer. A mouse reads what is under it. A finger has
 * nothing to hover with, so the place it touched stays read after it lifts; a scroll clears it.
 */
export function chartPointer(
  read: (clientX: number, box: DOMRect) => void,
  clear: () => void,
) {
  const at = (event: PointerEvent<SVGSVGElement>) =>
    read(event.clientX, event.currentTarget.getBoundingClientRect());
  return {
    onPointerDown: at,
    onPointerMove: at,
    onPointerCancel: clear,
    onPointerLeave: (event: PointerEvent<SVGSVGElement>) => {
      if (event.pointerType !== "touch") clear();
    },
  };
}
