import { useCallback, useSyncExternalStore } from "react";
import { pointAt } from "~/@/lib/uplift/home-lines";
import type { HomeRow } from "~/@/lib/uplift/home-shorts";

interface At {
  /** The row under the pointer, and the day it points at. */
  code: string;
  day: number;
  /** A mouse shows its day on every row. A finger covers its own row and asks only that one. */
  all: boolean;
}

/** The day that is pointed at in the list. Kept beside React, so a move redraws only what shows it. */
export interface Cursor {
  get: () => At | null;
  set: (at: At | null) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createCursor(): Cursor {
  let now: At | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => now,
    set: (at) => {
      if (at?.code === now?.code && at?.day === now?.day) return;
      now = at;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

/** The point a row shows, or -1 at rest, and whether the pointer is on this very row. */
export function useCursor(cursor: Cursor, row: HomeRow): { point: number; mine: boolean } {
  const read = useCallback(() => {
    const at = cursor.get();
    if (!at) return -1;
    const mine = at.code === row.code;
    if (!mine && !at.all) return -1;
    const point = pointAt(row, at.day);
    // One number, so that only a row whose point changed is drawn again.
    return point < 0 ? -1 : point * 2 + (mine ? 1 : 0);
  }, [cursor, row]);
  const packed = useSyncExternalStore(cursor.subscribe, read, () => -1);
  return packed < 0 ? { point: -1, mine: false } : { point: packed >> 1, mine: packed % 2 === 1 };
}

/** Whether the pointer is on this row's line. It changes twice, however far the pointer goes. */
export function useTouched(cursor: Cursor, code: string): boolean {
  return useSyncExternalStore(
    cursor.subscribe,
    () => cursor.get()?.code === code,
    () => false,
  );
}
