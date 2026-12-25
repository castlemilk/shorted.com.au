"use client";

import { useState } from "react";
import { Button } from "../primitives";

/** Copies a sample. Says so in words, for a reader who does not see the icon change. */
export function CopyText({ value, label = "Copy code" }: { value: string; label?: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setState("done");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2000);
  };
  return (
    <span className="sh-code-copy">
      <Button
        size="sm"
        variant="ghost"
        icon={state === "done" ? "check" : "copy"}
        aria-label={label}
        onClick={() => void copy()}
      />
      <span className="sh-visually-hidden" role="status">
        {state === "done" ? "Copied" : state === "failed" ? "Could not copy. Select the text instead." : ""}
      </span>
    </span>
  );
}
