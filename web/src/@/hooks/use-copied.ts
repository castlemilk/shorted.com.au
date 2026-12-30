"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Puts text on the clipboard and says whether it got there. Browsers inside other apps, and pages
 * opened without https, have no `navigator.clipboard` or refuse it: they still copy a selection.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const focused = document.activeElement;
    const field = document.createElement("textarea");
    field.value = text;
    field.readOnly = true;
    field.style.cssText = "position:fixed;top:0;opacity:0";
    // An open window sends the focus back from anything outside it.
    (focused?.closest("[role=dialog], dialog") ?? document.body).appendChild(field);
    try {
      field.focus({ preventScroll: true });
      field.select();
      return document.execCommand("copy");
    } catch {
      return false;
    } finally {
      field.remove();
      if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
    }
  }
}

const SHOWN_MS = 2000;

/**
 * For a button that copies. For two seconds after a press, `copied` or `failed` holds the key of
 * what was asked for, so that a copy that did not work is not met with silence.
 */
export function useCopied<Key extends string = "it">() {
  const [last, setLast] = useState<{ key: Key; ok: boolean } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => {
      gone.current = true;
      clearTimeout(timer.current);
    };
  }, []);

  const copy = useCallback(async (text: string, key: Key = "it" as Key) => {
    const ok = await copyText(text);
    if (gone.current) return ok;
    clearTimeout(timer.current);
    setLast({ key, ok });
    timer.current = setTimeout(() => setLast(null), SHOWN_MS);
    return ok;
  }, []);

  return {
    copy,
    copied: last?.ok ? last.key : null,
    failed: last && !last.ok ? last.key : null,
  };
}
