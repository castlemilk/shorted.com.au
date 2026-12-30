"use client";

import { useEffect, useState, type Dispatch, type SetStateAction } from "react";

/** What each page's controls were last set to, by address. Gone with a reload. */
const kept = new Map<string, unknown>();
/** The address that Back or Forward last went to, until something on the page is pressed. */
let returnedTo: string | null = null;

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    returnedTo = location.pathname;
  });
  window.addEventListener(
    "click",
    () => {
      returnedTo = null;
    },
    true,
  );
}

/** Whether the page on screen was reached with Back or Forward. */
export const cameBack = () => returnedTo === location.pathname;

/**
 * `useState` for what a reader chose on a page: a period, a tab, filters, the rows they loaded.
 * Back and Forward give it as they left it, so opening one row of a list does not cost them the
 * list. A link to the page starts afresh. `name` tells apart the values of one page.
 */
export function useKept<T>(name: string, initial: T): [T, Dispatch<SetStateAction<T>>] {
  const [value, setValue] = useState<T>(() => {
    if (typeof window === "undefined" || returnedTo !== location.pathname) return initial;
    const key = `${returnedTo} ${name}`;
    return kept.has(key) ? (kept.get(key) as T) : initial;
  });
  useEffect(() => {
    // The address is the new page's by the time an effect runs, and not yet while it renders.
    kept.set(`${location.pathname} ${name}`, value);
  }, [name, value]);
  return [value, setValue];
}
