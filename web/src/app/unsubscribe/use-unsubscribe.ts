"use client";

import { useState } from "react";

/** The newsletter's unsubscribe request, sent only when the reader presses the button. */
export function useUnsubscribe(token: string) {
  const [state, setState] = useState<"idle" | "loading" | "done" | "error">("idle");

  async function handleUnsubscribe() {
    setState("loading");
    try {
      const res = await fetch(
        `/api/unsubscribe?t=${encodeURIComponent(token)}`,
        { method: "POST" },
      );
      if (res.ok) {
        setState("done");
      } else {
        setState("error");
      }
    } catch {
      setState("error");
    }
  }

  return { state, handleUnsubscribe };
}
