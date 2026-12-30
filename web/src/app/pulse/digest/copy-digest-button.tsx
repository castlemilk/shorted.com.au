"use client";

import { Check, Code2, Copy } from "lucide-react";
import { useCopied } from "~/@/hooks/use-copied";

/** `embed` is built by the page, on the server, so the builder is not sent to the browser. */
export function CopyDigestButton({ markdown, embed }: { markdown: string; embed: string }) {
  const { copy, copied, failed } = useCopied<"md" | "embed">();

  return (
    <>
      <button
        type="button"
        onClick={() => void copy(markdown, "md")}
        className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors"
      >
        {copied === "md" ? (
          <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden />
        )}
        {copied === "md" ? "Copied Markdown" : failed === "md" ? "Copy failed" : "Copy Markdown Digest"}
      </button>
      <button
        type="button"
        onClick={() => void copy(embed, "embed")}
        className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors"
      >
        {copied === "embed" ? (
          <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden />
        ) : (
          <Code2 className="h-3.5 w-3.5" aria-hidden />
        )}
        {copied === "embed" ? "Copied Embed" : failed === "embed" ? "Copy failed" : "Copy Embed Widget"}
      </button>
    </>
  );
}
