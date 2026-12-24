"use client";

import { useRef } from "react";
import { useFeatureGate } from "~/@/hooks/use-feature-gate";
import { tickerOrAsx } from "./calculator-inputs";

/**
 * The metered ticker of the squeeze and reverse-DCF calculators (anonymous 3, signed in 10,
 * Premium unlimited). A code already run in this visit is not counted again.
 */
export function useCalculatorTicker(initialCode: string) {
  const gate = useFeatureGate("calculator_ticker");
  const seen = useRef<Set<string>>(new Set([initialCode]));

  /** Calls `apply` with the cleaned code, unless the visitor has none left. */
  const commit = (raw: string, apply: (code: string) => void) => {
    const code = tickerOrAsx(raw);
    if (!seen.current.has(code)) {
      if (!gate.attemptUse()) return;
      seen.current.add(code);
    }
    apply(code);
  };

  return { gate, commit };
}
