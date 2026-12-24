"use client";

import { useState } from "react";
import { Check, Code2, Copy } from "lucide-react";
import { buildEmbedSnippet } from "~/@/lib/embed/snippet";

const PULSE_EMBED_SNIPPET = buildEmbedSnippet({ kind: "pulse" }).html;

export function CopyDigestButton({ markdown }: { markdown: string }) {
  const [copied, setCopied] = useState<"md" | "embed" | null>(null);

  const handleCopy = async (kind: "md" | "embed") => {
    try {
      await navigator.clipboard.writeText(
        kind === "md" ? markdown : PULSE_EMBED_SNIPPET,
      );
      setCopied(kind);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      // Ignore restricted clipboard environments
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleCopy("md")}
        className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors"
      >
        {copied === "md" ? (
          <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden />
        ) : (
          <Copy className="h-3.5 w-3.5" aria-hidden />
        )}
        {copied === "md" ? "Copied Markdown" : "Copy Markdown Digest"}
      </button>
      <button
        type="button"
        onClick={() => void handleCopy("embed")}
        className="inline-flex items-center gap-1.5 rounded-md border bg-background px-3 py-1.5 text-xs font-medium text-foreground hover:bg-accent transition-colors"
      >
        {copied === "embed" ? (
          <Check className="h-3.5 w-3.5 text-emerald-500" aria-hidden />
        ) : (
          <Code2 className="h-3.5 w-3.5" aria-hidden />
        )}
        {copied === "embed" ? "Copied Embed" : "Copy Embed Widget"}
      </button>
    </>
  );
}
