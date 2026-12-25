"use client";

import { useState } from "react";
import { Button } from "../primitives";

/**
 * Copies the digest as markdown, or the code that embeds the pulse. The page builds that code on
 * the server and passes it in, so the builder is not sent to the browser.
 */
export function DigestCopy({ markdown, embed }: { markdown: string; embed: string }) {
  const [copied, setCopied] = useState<"digest" | "embed" | null>(null);
  const copy = async (what: "digest" | "embed") => {
    try {
      await navigator.clipboard.writeText(what === "digest" ? markdown : embed);
      setCopied(what);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      // A browser that refuses the clipboard leaves the button as it was.
    }
  };
  return (
    <>
      <Button icon={copied === "digest" ? "check" : "copy"} onClick={() => void copy("digest")}>
        {copied === "digest" ? "Copied" : "Copy as markdown"}
      </Button>
      <Button icon={copied === "embed" ? "check" : "code"} onClick={() => void copy("embed")}>
        {copied === "embed" ? "Copied" : "Copy embed"}
      </Button>
    </>
  );
}
