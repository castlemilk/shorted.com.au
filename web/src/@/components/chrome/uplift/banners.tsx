"use client";

import { GitPullRequest, TriangleAlert, X } from "lucide-react";

import { cn } from "~/@/lib/utils";

/**
 * The uplift's looks for the bars above the header: the design's banner (a
 * raised surface, a hairline, a coloured rule on its leading edge) stretched
 * across the page. Each bar stays in the flow, so the header docks at top 0
 * once it scrolls away.
 *
 * The shared banners (`ui/environment-banner`, `billing/past-due-banner`) keep
 * their own state and today's markup; they render these instead when
 * `useUiVariant()` reads "uplift". That is safe because every banner appears
 * only after an effect, never in the server HTML.
 */
const barClass = "border-b border-border bg-card text-foreground";

export function PreviewBar({ prNumber, onDismiss }: { prNumber: string | null; onDismiss: () => void }) {
  return (
    <div className={cn(barClass, "shadow-[inset_3px_0_0_hsl(var(--warn))]")}>
      <div className="mx-auto flex w-full max-w-[1280px] items-center justify-between gap-3 px-6 py-2">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[13px]">
          <GitPullRequest className="h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
          <span className="font-semibold">Preview Environment</span>
          {prNumber && (
            <>
              <span className="text-muted-foreground" aria-hidden="true">•</span>
              <a
                href={`https://github.com/benebsworth/shorted/pull/${prNumber}`}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-sm underline underline-offset-2 hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                PR #{prNumber}
              </a>
            </>
          )}
          <span className="text-muted-foreground" aria-hidden="true">•</span>
          <span className="text-muted-foreground">This is a preview deployment with test data</span>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="hit-target inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Dismiss banner"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

export function DevelopmentBar({ apiUrl }: { apiUrl: string }) {
  return (
    <div className={cn(barClass, "shadow-[inset_3px_0_0_hsl(var(--info))]")}>
      <div className="mx-auto flex w-full max-w-[1280px] items-center gap-2 px-6 py-1 text-xs">
        <TriangleAlert className="h-3.5 w-3.5 shrink-0 text-info" aria-hidden="true" />
        <span>Development Mode</span>
        <span className="text-muted-foreground" aria-hidden="true">•</span>
        <span className="truncate font-mono text-muted-foreground">API: {apiUrl}</span>
      </div>
    </div>
  );
}

export function PastDueBar({ text }: { text: string }) {
  return (
    <div
      role="alert"
      className="border-b border-border bg-card text-sm text-foreground shadow-[inset_3px_0_0_hsl(var(--warn))]"
    >
      <div className="mx-auto flex w-full max-w-[1280px] flex-col gap-2 px-6 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-start gap-2.5">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
          <span>{text}</span>
        </p>
        <a
          href="/billing/portal"
          className="inline-flex h-8 shrink-0 items-center self-start rounded-md border border-border bg-card px-3 text-[13px] font-medium shadow-highlight transition-colors hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:self-auto"
        >
          Update your card
        </a>
      </div>
    </div>
  );
}
