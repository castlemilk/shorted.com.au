"use client";

import { Check, Share2 } from "lucide-react";
import { useCopied } from "~/@/hooks/use-copied";

interface CopyProfileLinkProps {
  path: string;
  name: string;
}

export function CopyProfileLink({ path, name }: CopyProfileLinkProps) {
  const { copy, copied, failed } = useCopied();

  const handleCopy = async () => {
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://shorted.com.au";
    const url = `${origin}${path}?utm_source=investor_profile&utm_medium=share`;
    await copy(url);
  };

  return (
    <button
      type="button"
      onClick={() => void handleCopy()}
      aria-label={`Copy share link for ${name}`}
      className="inline-flex min-h-10 items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
    >
      {copied ? (
        <>
          <Check className="size-3.5 text-primary" aria-hidden="true" />
          Link copied
        </>
      ) : (
        <>
          <Share2 className="size-3.5" aria-hidden="true" />
          {failed ? "Copy failed" : "Share"}
        </>
      )}
    </button>
  );
}
