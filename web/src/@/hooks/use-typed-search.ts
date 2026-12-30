"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const PAUSE_MS = 300;
const NOTHING: never[] = [];

/**
 * Searches for what is typed, once the typing pauses.
 *
 * - The matches of the last answer stay until the next one, so that a list
 *   does not blink. `isSearching` says that they belong to an earlier text.
 * - An answer to an earlier text never replaces a later one.
 * - `failed` is not "no matches": `search` must reject when its call fails.
 *
 * `narrow` names anything else the answer depends on, such as filters.
 */
export function useTypedSearch<T>(
  typed: string,
  search: (text: string) => Promise<readonly T[]>,
  { minLength = 1, narrow = "" }: { minLength?: number; narrow?: string } = {},
) {
  const text = typed.trim();
  const asks = text.length >= minLength;
  const question = `${text}\n${narrow}`;
  const [answer, setAnswer] = useState<{
    question: string;
    matches: readonly T[];
    failed: boolean;
  } | null>(null);
  const [tries, setTries] = useState(0);
  const latest = useRef(search);
  useEffect(() => {
    latest.current = search;
  });

  useEffect(() => {
    if (!asks) {
      setAnswer(null);
      return;
    }
    let current = true;
    const timer = setTimeout(() => {
      latest.current(text).then(
        (matches) => {
          if (current) setAnswer({ question, matches, failed: false });
        },
        (error: unknown) => {
          console.error("Error searching stocks:", error);
          if (current) setAnswer({ question, matches: NOTHING, failed: true });
        },
      );
    }, PAUSE_MS);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [asks, text, question, tries]);

  const retry = useCallback(() => {
    setAnswer(null);
    setTries((n) => n + 1);
  }, []);

  const answered = asks && answer?.question === question;
  return {
    matches: asks ? (answer?.matches ?? NOTHING) : NOTHING,
    isSearching: asks && !answered,
    /** The answer to what is typed now is here: the matches, or the failure. */
    answered,
    failed: answered && (answer?.failed ?? false),
    retry,
  };
}
