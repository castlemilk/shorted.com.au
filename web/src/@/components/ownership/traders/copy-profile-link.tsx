"use client";

import { useState } from "react";
import { Check, Share2 } from "lucide-react";

interface CopyProfileLinkProps {
  path: string;
  name: string;
}

export function CopyProfileLink({ path, name }: CopyProfileLinkProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const origin =
      typeof window !== "undefined"
        ? window.location.origin
        : "https://shorted.com.au";
    const url = `${origin}${path}?utm_source=investor_profile&utm_medium=share`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore restricted clipboard contexts
    }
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
          Share
        </>
      )}
    </button>
  );
}
