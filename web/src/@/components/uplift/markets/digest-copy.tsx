"use client";

import { useCopied } from "~/@/hooks/use-copied";
import { Button } from "../primitives";

/**
 * Copies the digest as markdown, or the code that embeds the pulse. The page builds that code on
 * the server and passes it in, so the builder is not sent to the browser.
 */
export function DigestCopy({ markdown, embed }: { markdown: string; embed: string }) {
  const { copy, copied, failed } = useCopied<"digest" | "embed">();
  return (
    <>
      <Button icon={copied === "digest" ? "check" : "copy"} onClick={() => void copy(markdown, "digest")}>
        {copied === "digest" ? "Copied" : failed === "digest" ? "Copy failed" : "Copy as markdown"}
      </Button>
      <Button icon={copied === "embed" ? "check" : "code"} onClick={() => void copy(embed, "embed")}>
        {copied === "embed" ? "Copied" : failed === "embed" ? "Copy failed" : "Copy embed"}
      </Button>
    </>
  );
}
