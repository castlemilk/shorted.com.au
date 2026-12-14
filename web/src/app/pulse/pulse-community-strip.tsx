"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { MessageSquare, ArrowRight, Bell } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/@/components/ui/card";
import { Badge } from "~/@/components/ui/badge";
import type { CommunityOverviewSummary } from "~/@/types/community";

export interface PulseCommunityCandidate {
  code: string;
  name: string;
  shortPct: number;
}

interface BatchSummaryResponse {
  summaries?: Array<{
    stockCode: string;
    summary: CommunityOverviewSummary;
  }>;
}

export function PulseCommunityStrip({
  candidates,
}: {
  candidates: readonly PulseCommunityCandidate[];
}) {
  const [summaryMap, setSummaryMap] = useState<
    Record<string, CommunityOverviewSummary>
  >({});

  const topCandidates = candidates.slice(0, 8);
  const codesKey = topCandidates.map((c) => c.code).join(",");

  useEffect(() => {
    if (!codesKey || typeof fetch !== "function") return;
    let active = true;
    fetch(`/api/community/summaries?codes=${encodeURIComponent(codesKey)}`)
      .then((res) => (res.ok ? (res.json() as Promise<BatchSummaryResponse>) : null))
      .then((payload) => {
        if (!active || !payload?.summaries) return;
        const next: Record<string, CommunityOverviewSummary> = {};
        for (const item of payload.summaries) {
          next[item.stockCode] = item.summary;
        }
        setSummaryMap(next);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [codesKey]);

  if (topCandidates.length === 0) return null;

  const ranked = [...topCandidates]
    .map((candidate) => {
      const summary = summaryMap[candidate.code];
      const activityCount =
        (summary?.threadCount ?? 0) + (summary?.pulseCount ?? 0);
      return { candidate, summary, activityCount };
    })
    .sort((a, b) => b.activityCount - a.activityCount || b.candidate.shortPct - a.candidate.shortPct)
    .slice(0, 6);

  return (
    <section aria-labelledby="pulse-community-heading" className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2
            id="pulse-community-heading"
            className="text-lg font-semibold tracking-tight flex items-center gap-2"
          >
            <MessageSquare className="h-4 w-4 text-primary" aria-hidden />
            Most Discussed Shorted Stocks
          </h2>
          <p className="text-xs text-muted-foreground">
            Community thesis threads &amp; quick alerts across today&apos;s active short-interest movers
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {ranked.map(({ candidate, summary, activityCount }) => {
          const threshold = Math.max(1, Math.ceil(candidate.shortPct + 1));
          return (
            <Card key={candidate.code} className="hover:border-primary/40 transition-colors">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <CardTitle className="text-sm font-mono flex items-center gap-2">
                      <Link
                        href={`/shorts/${candidate.code}/community`}
                        prefetch={false}
                        className="text-primary hover:underline"
                      >
                        {candidate.code}
                      </Link>
                      <Badge variant="secondary" className="text-[10px] font-mono tabular-nums">
                        {candidate.shortPct.toFixed(2)}%
                      </Badge>
                    </CardTitle>
                    <CardDescription className="text-xs truncate mt-0.5">
                      {candidate.name}
                    </CardDescription>
                  </div>
                  <Link
                    href={`/alerts?stock=${encodeURIComponent(candidate.code)}&condition=short-interest-above&threshold=${threshold}`}
                    prefetch={false}
                    aria-label={`Set alert for ${candidate.code}`}
                    title={`Set short-interest alert for ${candidate.code}`}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border/60 text-muted-foreground hover:border-primary/50 hover:text-primary transition-colors"
                  >
                    <Bell className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                </div>
              </CardHeader>
              <CardContent className="pt-0 space-y-2">
                <p className="text-xs text-muted-foreground line-clamp-2">
                  {summary?.topThread?.title
                    ? summary.topThread.title
                    : activityCount > 0
                      ? `${summary?.threadCount ?? 0} thread${(summary?.threadCount ?? 0) === 1 ? "" : "s"} · ${summary?.pulseCount ?? 0} pulse note${(summary?.pulseCount ?? 0) === 1 ? "" : "s"}`
                      : `No thesis posted yet — share your bear or bull view on ${candidate.code}.`}
                </p>
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-muted-foreground">
                    {activityCount > 0
                      ? `${activityCount} community post${activityCount === 1 ? "" : "s"}`
                      : "Open for first thesis"}
                  </span>
                  <Link
                    href={`/shorts/${candidate.code}/community`}
                    prefetch={false}
                    className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
                  >
                    {activityCount > 0 ? "Join discussion" : "Start thesis"}
                    <ArrowRight className="h-3 w-3" aria-hidden />
                  </Link>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
