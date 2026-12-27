"use client";

import { CircleAlert, RefreshCw } from "lucide-react";
import { Button } from "~/@/components/ui/button";

/** Fills a tile whose figures did not come, in place of an empty one that reads as "there are none". */
export function TileFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center"
    >
      <CircleAlert className="h-5 w-5 text-muted-foreground" aria-hidden />
      <p className="text-sm text-muted-foreground">{what} did not load.</p>
      <Button variant="outline" size="sm" className="h-8" onClick={onRetry}>
        <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
        Try again
      </Button>
    </div>
  );
}

/** One line over a tile that has the rest of its figures. */
export function TilePartFailed({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <p role="status" className="flex items-center gap-2 px-3 py-1 text-xs text-muted-foreground">
      <CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />
      <span className="min-w-0">{what} did not load.</span>
      <button
        type="button"
        onClick={onRetry}
        className="shrink-0 rounded py-1 underline underline-offset-4 hover:text-foreground"
      >
        Try again
      </button>
    </p>
  );
}
