"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SqueezeFigures } from "./squeeze-figures";

export type SqueezeSource =
  | { state: "example" | "loading" | "failed" }
  | { state: "loaded"; asOf: string };

/**
 * Fills the squeeze calculator with a stock's own figures: when it opens on a stock's link, and
 * when another code is entered. Until then the fields hold an example, and say so.
 */
export function useSqueezeFigures(
  initialCode: string,
  apply: (figures: SqueezeFigures) => void,
) {
  const [source, setSource] = useState<SqueezeSource>({ state: "example" });
  const wanted = useRef("");
  const applyLatest = useRef(apply);
  useEffect(() => {
    applyLatest.current = apply;
  });

  const load = useCallback(async (code: string) => {
    wanted.current = code;
    setSource({ state: "loading" });
    try {
      const { loadSqueezeFigures } = await import("./squeeze-figures");
      const figures = await loadSqueezeFigures(code);
      if (wanted.current !== code) return;
      applyLatest.current(figures);
      setSource({ state: "loaded", asOf: figures.asOf });
    } catch {
      if (wanted.current === code) setSource({ state: "failed" });
    }
  }, []);

  // "ASX" is where the calculator opens with no stock chosen.
  useEffect(() => {
    if (initialCode !== "ASX") void load(initialCode);
  }, [initialCode, load]);

  return { source, load };
}

/** What the fields hold, in a sentence. */
export function squeezeSourceText(source: SqueezeSource, code: string): string {
  switch (source.state) {
    case "loading":
      return `Loading ${code}’s latest figures…`;
    case "loaded": {
      const day = new Date(`${source.asOf}T00:00:00Z`).toLocaleDateString("en-AU", {
        day: "numeric",
        month: "short",
        year: "numeric",
        timeZone: "UTC",
      });
      return `${code}’s latest reported short position, with its price and 20-day volume to ${day}. Change any of them.`;
    }
    case "failed":
      return `${code}’s figures did not load. The ones here are not its own: enter them, or try again.`;
    case "example":
      return `These figures are an example, not ${code}’s own.`;
  }
}
