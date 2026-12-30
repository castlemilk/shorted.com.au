"use client";

import { useEffect } from "react";
import { reportFlaggrError } from "~/@/lib/analytics-events";
import { isRateLimitError } from "~/@/lib/retry";
import { isStaleBuildError, reloadForNewBuild } from "~/@/lib/stale-build";

/**
 * What every error page does with its error: logs it, reports it, and loads the page anew where a
 * release has replaced the one this tab came from. Returns what its "Try again" does.
 */
export function usePageError(
  error: Error & { digest?: string },
  { boundary, label }: { boundary: string; label: string },
  retry: () => void,
): () => void {
  useEffect(() => {
    console.error(label, error);
    if (error?.digest) console.error("Error digest:", error.digest);
    if (isRateLimitError(error)) return;
    reportFlaggrError(error, { boundary, digest: error?.digest });
    if (isStaleBuildError(error)) reloadForNewBuild();
  }, [error, boundary, label]);

  return isStaleBuildError(error) ? () => window.location.reload() : retry;
}
