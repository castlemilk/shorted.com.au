import { useState, useSyncExternalStore } from "react";

const never = () => () => undefined;

/**
 * True for what the browser drew by itself, after a step to another page or a press, and false
 * for what came with the page's HTML. It does not change while the component is there.
 */
export function useMountedLater(): boolean {
  const here = useSyncExternalStore(
    never,
    () => true,
    () => false,
  );
  return useState(here)[0];
}
