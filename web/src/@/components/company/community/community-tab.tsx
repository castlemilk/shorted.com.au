"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import {
  type PublicCommunityPulseItem,
  type PublicCommunityThread,
} from "~/@/types/community";
import { stockTabHref } from "~/@/lib/stocks/stock-tabs";
import { type CommunityPromptSeed } from "~/@/lib/community/prompt-seeds";
import { CommunityPulseForm } from "./community-pulse-form";
import { CommunityPulseRail } from "./community-pulse-rail";
import { CommunityThreadForm } from "./community-thread-form";
import { CommunityThreadList } from "./community-thread-list";

interface CommunityTabProps {
  stockCode: string;
  threads?: PublicCommunityThread[];
  pulse?: PublicCommunityPulseItem[];
  promptSeeds?: CommunityPromptSeed[];
}

function parseCommunityDate(
  value: PublicCommunityThread["createdAt"] | string,
) {
  if (value instanceof Date) {
    return value;
  }

  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? new Date(0) : parsed;
}

function normalizeThread(thread: PublicCommunityThread): PublicCommunityThread {
  return {
    ...thread,
    createdAt: parseCommunityDate(thread.createdAt),
    updatedAt: parseCommunityDate(thread.updatedAt),
    lastActivityAt: parseCommunityDate(thread.lastActivityAt),
  };
}

function normalizePulseItem(
  item: PublicCommunityPulseItem,
): PublicCommunityPulseItem {
  return {
    ...item,
    createdAt: parseCommunityDate(item.createdAt),
    updatedAt: parseCommunityDate(item.updatedAt),
  };
}

async function fetchCommunityJson<T>(
  url: string,
  signal: AbortSignal,
): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) {
    throw new Error(`Community request failed with ${response.status}`);
  }

  return response.json() as Promise<T>;
}

export function CommunityTab({
  stockCode,
  threads,
  pulse,
  promptSeeds,
}: CommunityTabProps) {
  const { data: session, status } = useSession();
  const shouldFetchThreads = threads === undefined;
  const shouldFetchPulse = pulse === undefined;
  const [threadItems, setThreadItems] = useState<PublicCommunityThread[]>(
    () => threads ?? [],
  );
  const [pulseItems, setPulseItems] = useState<PublicCommunityPulseItem[]>(
    () => pulse ?? [],
  );
  const [isLoading, setIsLoading] = useState(
    shouldFetchThreads || shouldFetchPulse,
  );
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!shouldFetchThreads && !shouldFetchPulse) {
      return;
    }

    const controller = new AbortController();
    let cancelled = false;

    async function loadCommunityActivity() {
      setIsLoading(true);
      setLoadError(false);

      try {
        const [threadsPayload, pulsePayload] = await Promise.all([
          shouldFetchThreads
            ? fetchCommunityJson<{ threads?: PublicCommunityThread[] }>(
                `/api/community/${stockCode}/threads`,
                controller.signal,
              )
            : Promise.resolve({ threads }),
          shouldFetchPulse
            ? fetchCommunityJson<{ pulse?: PublicCommunityPulseItem[] }>(
                `/api/community/${stockCode}/pulse`,
                controller.signal,
              )
            : Promise.resolve({ pulse }),
        ]);

        if (cancelled) {
          return;
        }

        if (shouldFetchThreads) {
          setThreadItems((threadsPayload.threads ?? []).map(normalizeThread));
        }

        if (shouldFetchPulse) {
          setPulseItems((pulsePayload.pulse ?? []).map(normalizePulseItem));
        }
      } catch (error) {
        if (!cancelled && (error as Error).name !== "AbortError") {
          setLoadError(true);
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void loadCommunityActivity();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [pulse, shouldFetchPulse, shouldFetchThreads, stockCode, threads]);

  return (
    <div className="space-y-6">
      {session?.user?.id ? (
        <div className="flex flex-wrap gap-3">
          <CommunityThreadForm
            stockCode={stockCode}
            promptSeeds={promptSeeds}
            onCreated={(thread) =>
              setThreadItems((current) => [normalizeThread(thread), ...current])
            }
          />
          <CommunityPulseForm
            stockCode={stockCode}
            onCreated={(pulseItem) =>
              setPulseItems((current) => [normalizePulseItem(pulseItem), ...current])
            }
          />
        </div>
      ) : status === "loading" ? (
        // Not known yet: a member is not asked to sign in.
        <div className="h-10" aria-hidden />
      ) : (
        <Link
          href={`/signin?callbackUrl=${encodeURIComponent(
            stockTabHref(stockCode, "community"),
          )}`}
          className="inline-flex items-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium hover:bg-accent"
        >
          Sign in to post
        </Link>
      )}

      {isLoading ? (
        <div
          role="status"
          className="rounded-md border border-dashed border-border bg-muted/30 px-4 py-3 text-sm text-muted-foreground"
        >
          Loading community activity...
        </div>
      ) : null}

      {loadError ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          Unable to load community activity right now.
        </div>
      ) : null}

      {/* An empty list says that nobody has posted, so it waits until the posts have been read. */}
      {(!isLoading && !loadError) || threadItems.length > 0 || pulseItems.length > 0 ? (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(320px,0.9fr)]">
          <CommunityThreadList stockCode={stockCode} threads={threadItems} />
          <CommunityPulseRail pulse={pulseItems} />
        </div>
      ) : null}
    </div>
  );
}
