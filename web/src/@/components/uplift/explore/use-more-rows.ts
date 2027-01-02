"use client";

import { useEffect, type RefObject } from "react";

/** How far under the screen the end of the list may be when more of it is added. */
const AHEAD = 600;

/**
 * Adds rows to a list as its reader scrolls down to the end of it. `end` is what comes after the
 * last row. Nothing is added on the way up, past the list, or while the keyboard is on `button`,
 * which would take it out of sight: a press of that button adds rows too.
 */
export function useMoreRows(on: boolean, end: RefObject<HTMLElement | null>, button: RefObject<HTMLElement | null>, add: () => void) {
  useEffect(() => {
    if (!on) return;
    let was = window.scrollY;
    const look = () => {
      const down = window.scrollY > was;
      was = window.scrollY;
      if (!down || !end.current || (button.current && button.current === document.activeElement)) return;
      const { top } = end.current.getBoundingClientRect();
      if (top > 0 && top < window.innerHeight + AHEAD) add();
    };
    window.addEventListener("scroll", look, { passive: true });
    return () => window.removeEventListener("scroll", look);
  }, [on, end, button, add]);
}
