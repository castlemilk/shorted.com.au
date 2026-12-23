"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { listEnrichmentJobs } from "~/app/actions/listEnrichmentJobs";
import { EnrichmentJobStatus, type EnrichmentJob } from "~/gen/shorts/v1alpha1/enrichment_pb";
import { RefreshCw, LoaderCircle, Play } from "lucide-react";
import { processQueuedJobsAction } from "~/app/actions/processQueuedJobs";

function getStatusLabel(status: EnrichmentJobStatus) {
  switch (status) {
    case EnrichmentJobStatus.QUEUED:
      return "Queued";
    case EnrichmentJobStatus.PROCESSING:
      return "Processing";
    case EnrichmentJobStatus.COMPLETED:
      return "Completed";
    case EnrichmentJobStatus.FAILED:
      return "Failed";
    case EnrichmentJobStatus.CANCELLED:
      return "Cancelled";
    default:
      return "Unknown";
  }
}

function formatTimestamp(
  timestamp: { seconds: bigint; nanos: number } | undefined | null,
) {
  if (!timestamp) return "—";
  const date = new Date(Number(timestamp.seconds) * 1000);
  return date.toLocaleString();
}

interface JobCategoryState {
  jobs: EnrichmentJob[];
  offset: number;
  hasMore: boolean;
  isLoadingMore: boolean;
  totalCount: number;
}

const INITIAL_BATCH_SIZE = 10;
const LOAD_MORE_BATCH_SIZE = 10;

export function EnrichmentJobsStatus() {
  const [activeState, setActiveState] = useState<JobCategoryState>({
    jobs: [],
    offset: 0,
    hasMore: true,
    isLoadingMore: false,
    totalCount: 0,
  });
  const [completedState, setCompletedState] = useState<JobCategoryState>({
    jobs: [],
    offset: 0,
    hasMore: true,
    isLoadingMore: false,
    totalCount: 0,
  });
  const [failedState, setFailedState] = useState<JobCategoryState>({
    jobs: [],
    offset: 0,
    hasMore: true,
    isLoadingMore: false,
    totalCount: 0,
  });

  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processError, setProcessError] = useState<string | null>(null);
  const [processSuccess, setProcessSuccess] = useState<string | null>(null);

  // Refs for infinite scroll observers
  const activeObserverTarget = useRef<HTMLDivElement>(null);
  const completedObserverTarget = useRef<HTMLDivElement>(null);
  const failedObserverTarget = useRef<HTMLDivElement>(null);

  const loadActiveJobsBatch = useCallback(
    async (isRefresh = false) => {
      if (!isRefresh && (activeState.isLoadingMore || !activeState.hasMore))
        return;

      if (!isRefresh)
        setActiveState((prev) => ({ ...prev, isLoadingMore: true }));
      try {
        const result = await listEnrichmentJobs(
          isRefresh ? INITIAL_BATCH_SIZE : LOAD_MORE_BATCH_SIZE,
          isRefresh ? 0 : activeState.offset,
          0, // 0 = all, we'll filter client side for now as the backend doesn't support multiple status filters
        );

        // Filter for active jobs (QUEUED or PROCESSING)
        const newActive = (result.jobs ?? []).filter(
          (j) =>
            j.status === EnrichmentJobStatus.QUEUED ||
            j.status === EnrichmentJobStatus.PROCESSING,
        );

        setActiveState((prev) => {
          const updatedJobs = isRefresh
            ? newActive
            : [...prev.jobs, ...newActive];
          return {
            ...prev,
            jobs: updatedJobs,
            offset: isRefresh
              ? newActive.length
              : prev.offset + newActive.length,
            // Since we filter client side, hasMore is a bit tricky.
            // We'll assume if we got fewer jobs than requested, we've reached the end of ALL jobs.
            hasMore:
              (result.jobs ?? []).length >=
              (isRefresh ? INITIAL_BATCH_SIZE : LOAD_MORE_BATCH_SIZE),
            isLoadingMore: false,
            totalCount: updatedJobs.length, // approximation
          };
        });
      } catch (error) {
        console.error("Failed to load active jobs:", error);
        if (!isRefresh)
          setActiveState((prev) => ({ ...prev, isLoadingMore: false }));
      }
    },
    [activeState.isLoadingMore, activeState.hasMore, activeState.offset],
  );

  const loadInitialJobs = useCallback(async () => {
    setIsLoading(true);
    try {
      const [completedRes, failedRes] = await Promise.all([
        listEnrichmentJobs(
          INITIAL_BATCH_SIZE,
          0,
          EnrichmentJobStatus.COMPLETED,
        ),
        listEnrichmentJobs(INITIAL_BATCH_SIZE, 0, EnrichmentJobStatus.FAILED),
      ]);

      await loadActiveJobsBatch(true);

      setCompletedState({
        jobs: completedRes.jobs ?? [],
        offset: (completedRes.jobs ?? []).length,
        hasMore:
          (completedRes.jobs ?? []).length < (completedRes.totalCount ?? 0),
        isLoadingMore: false,
        totalCount: completedRes.totalCount ?? 0,
      });

      setFailedState({
        jobs: failedRes.jobs ?? [],
        offset: (failedRes.jobs ?? []).length,
        hasMore: (failedRes.jobs ?? []).length < (failedRes.totalCount ?? 0),
        isLoadingMore: false,
        totalCount: failedRes.totalCount ?? 0,
      });
    } catch (error) {
      console.error("Failed to load initial jobs:", error);
    } finally {
      setIsLoading(false);
    }
  }, [loadActiveJobsBatch]);

  const loadMoreCompleted = useCallback(async () => {
    if (completedState.isLoadingMore || !completedState.hasMore) return;

    setCompletedState((prev) => ({ ...prev, isLoadingMore: true }));
    try {
      const result = await listEnrichmentJobs(
        LOAD_MORE_BATCH_SIZE,
        completedState.offset,
        EnrichmentJobStatus.COMPLETED,
      );
      const newJobs = result.jobs ?? [];
      setCompletedState((prev) => ({
        ...prev,
        jobs: [...prev.jobs, ...newJobs],
        offset: prev.offset + newJobs.length,
        hasMore: prev.offset + newJobs.length < (result.totalCount ?? 0),
        isLoadingMore: false,
        totalCount: result.totalCount ?? 0,
      }));
    } catch (error) {
      console.error("Failed to load more completed jobs:", error);
      setCompletedState((prev) => ({ ...prev, isLoadingMore: false }));
    }
  }, [
    completedState.isLoadingMore,
    completedState.hasMore,
    completedState.offset,
  ]);

  const loadMoreFailed = useCallback(async () => {
    if (failedState.isLoadingMore || !failedState.hasMore) return;

    setFailedState((prev) => ({ ...prev, isLoadingMore: true }));
    try {
      const result = await listEnrichmentJobs(
        LOAD_MORE_BATCH_SIZE,
        failedState.offset,
        EnrichmentJobStatus.FAILED,
      );
      const newJobs = result.jobs ?? [];
      setFailedState((prev) => ({
        ...prev,
        jobs: [...prev.jobs, ...newJobs],
        offset: prev.offset + newJobs.length,
        hasMore: prev.offset + newJobs.length < (result.totalCount ?? 0),
        isLoadingMore: false,
        totalCount: result.totalCount ?? 0,
      }));
    } catch (error) {
      console.error("Failed to load more failed jobs:", error);
      setFailedState((prev) => ({ ...prev, isLoadingMore: false }));
    }
  }, [failedState.isLoadingMore, failedState.hasMore, failedState.offset]);

  const refreshAll = useCallback(async () => {
    setIsRefreshing(true);
    await loadInitialJobs();
    setIsRefreshing(false);
  }, [loadInitialJobs]);

  const handleProcessQueued = useCallback(async () => {
    setIsProcessing(true);
    setProcessError(null);
    setProcessSuccess(null);
    try {
      const result = await processQueuedJobsAction();
      setProcessSuccess(result?.message ?? "Processing triggered successfully");
      // Refresh jobs after a short delay to see the status change
      setTimeout(() => {
        void refreshAll();
      }, 2000);
    } catch (error) {
      setProcessError(
        error instanceof Error ? error.message : "Failed to trigger processing",
      );
    } finally {
      setIsProcessing(false);
    }
  }, [refreshAll]);

  useEffect(() => {
    void loadInitialJobs();
    // Poll every 10 seconds for active jobs only
    const interval = setInterval(() => {
      void loadActiveJobsBatch(true);
    }, 10000);

    return () => clearInterval(interval);
  }, [loadInitialJobs, loadActiveJobsBatch]);

  // Intersection Observers for infinite scroll
  useEffect(() => {
    const activeEl = activeObserverTarget.current;
    if (!activeEl) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void loadActiveJobsBatch();
        }
      },
      { threshold: 0.1 },
    );

    observer.observe(activeEl);
    return () => observer.disconnect();
  }, [loadActiveJobsBatch]);

  useEffect(() => {
    const completedEl = completedObserverTarget.current;
    if (!completedEl) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void loadMoreCompleted();
        }
      },
      { threshold: 0.1 },
    );

    observer.observe(completedEl);
    return () => observer.disconnect();
  }, [loadMoreCompleted]);

  useEffect(() => {
    const failedEl = failedObserverTarget.current;
    if (!failedEl) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          void loadMoreFailed();
        }
      },
      { threshold: 0.1 },
    );

    observer.observe(failedEl);
    return () => observer.disconnect();
  }, [loadMoreFailed]);

  const queuedJobs = activeState.jobs.filter(
    (job) => job.status === EnrichmentJobStatus.QUEUED,
  );
  const processingJobs = activeState.jobs.filter(
    (job) => job.status === EnrichmentJobStatus.PROCESSING,
  );

  if (isLoading) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Enrichment Jobs</CardTitle>
          <CardDescription>Loading...</CardDescription>
        </CardHeader>
        <CardContent className="flex justify-center py-8">
          <LoaderCircle className="h-8 w-8 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="max-h-[800px] flex flex-col">
      <CardHeader className="flex-shrink-0">
        <div className="flex items-center justify-between">
          <div>
            <CardTitle>Enrichment Jobs</CardTitle>
            <CardDescription>
              {activeState.jobs.length} active, {completedState.totalCount}{" "}
              completed, {failedState.totalCount} failed
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            {queuedJobs.length > 0 && (
              <Button
                variant="default"
                size="sm"
                onClick={handleProcessQueued}
                disabled={isProcessing}
              >
                <Play
                  className={`h-4 w-4 mr-2 ${isProcessing ? "animate-pulse" : ""}`}
                />
                {isProcessing ? "Processing..." : `Process ${queuedJobs.length} Queued`}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={refreshAll}
              disabled={isRefreshing}
            >
              <RefreshCw
                className={`h-4 w-4 mr-2 ${isRefreshing ? "animate-spin" : ""}`}
              />
              Refresh
            </Button>
          </div>
        </div>
      </CardHeader>
      {(processError != null || processSuccess != null) && (
        <CardContent className="pb-2">
          {processError && (
            <div className="text-sm text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/20 p-2 rounded border border-red-200 dark:border-red-800 uplift:border-destructive/30 uplift:bg-destructive/10 uplift:text-destructive">
              {processError}
            </div>
          )}
          {processSuccess && (
            <div className="text-sm text-lime-700 dark:text-lime-300 bg-lime-600/10 p-2 rounded border border-lime-600/30 uplift:border-gain/30 uplift:bg-gain/10 uplift:text-gain">
              {processSuccess}
            </div>
          )}
        </CardContent>
      )}
      <CardContent className="flex-grow overflow-y-auto space-y-6">
        {/* Active Jobs Section (Polling + Infinite Scroll) */}
        {(queuedJobs.length > 0 || processingJobs.length > 0) && (
          <div className="space-y-4">
            {queuedJobs.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold mb-2 flex items-center gap-2 text-yellow-600 dark:text-yellow-400 uplift:text-warn">
                  <span className="h-2 w-2 rounded-full bg-yellow-500 uplift:bg-warn animate-pulse" />
                  Queued ({queuedJobs.length})
                </h3>
                <div className="space-y-2">
                  {queuedJobs.map((job) => (
                    <div
                      key={job.jobId}
                      className="flex items-center justify-between p-2 border rounded-md text-sm bg-muted/30"
                    >
                      <div className="flex items-center gap-2">
                        <Badge
                          variant="secondary"
                          className="font-normal uppercase tracking-wider text-[10px]"
                        >
                          {getStatusLabel(job.status)}
                        </Badge>
                        <span className="font-mono font-medium">
                          {job.stockCode}
                        </span>
                        <span className="text-muted-foreground text-xs">
                          {formatTimestamp(job.createdAt)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {processingJobs.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold mb-2 flex items-center gap-2 text-primary">
                  <span className="h-2 w-2 rounded-full bg-primary animate-pulse" />
                  Processing ({processingJobs.length})
                </h3>
                <div className="space-y-2">
                  {processingJobs.map((job) => (
                    <div
                      key={job.jobId}
                      className="flex items-center justify-between p-2 border rounded-md text-sm bg-primary/5 border-primary/30"
                    >
                      <div className="flex items-center gap-2">
                        <Badge
                          variant="default"
                          className="font-normal uppercase tracking-wider text-[10px]"
                        >
                          {getStatusLabel(job.status)}
                        </Badge>
                        <span className="font-mono font-medium">
                          {job.stockCode}
                        </span>
                        <span className="text-muted-foreground text-xs">
                          Started: {formatTimestamp(job.startedAt)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Observer target for active jobs */}
            <div
              ref={activeObserverTarget}
              className="h-4 w-full flex justify-center py-2"
            >
              {activeState.isLoadingMore && (
                <LoaderCircle className="h-4 w-4 animate-spin text-muted-foreground" />
              )}
            </div>
          </div>
        )}

        {/* Completed Jobs Section (Infinite Scroll) */}
        <div className="space-y-2">
          <h3 className="text-sm font-semibold sticky top-0 bg-background/95 backdrop-blur py-1 z-10">
            Completed ({completedState.totalCount})
          </h3>
          <div className="space-y-2">
            {completedState.jobs.map((job) => (
              <div
                key={job.jobId}
                className="flex items-center justify-between p-2 border rounded-md text-sm hover:bg-muted/50 transition-colors"
              >
                <div className="flex items-center gap-2">
                  <Badge
                    variant="outline"
                    className="font-normal uppercase tracking-wider text-[10px] text-lime-700 dark:text-lime-300 border-lime-600/30 bg-lime-600/10 uplift:border-gain/30 uplift:bg-gain/10 uplift:text-gain"
                  >
                    {getStatusLabel(job.status)}
                  </Badge>
                  <span className="font-mono font-medium">{job.stockCode}</span>
                  {job.enrichmentId && (
                    <span className="text-muted-foreground text-[10px] bg-muted px-1.5 py-0.5 rounded">
                      ID: {job.enrichmentId.substring(0, 8)}
                    </span>
                  )}
                </div>
                <span className="text-muted-foreground text-xs font-normal">
                  {formatTimestamp(job.completedAt)}
                </span>
              </div>
            ))}

            {/* Observer target for completed jobs */}
            <div
              ref={completedObserverTarget}
              className="h-4 w-full flex justify-center py-4"
            >
              {completedState.isLoadingMore && (
                <LoaderCircle className="h-4 w-4 animate-spin text-muted-foreground" />
              )}
              {!completedState.hasMore && completedState.jobs.length > 0 && (
                <span className="text-[10px] text-muted-foreground italic">
                  End of list
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Failed Jobs Section (Infinite Scroll) */}
        {failedState.totalCount > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-semibold sticky top-0 bg-background/95 backdrop-blur py-1 z-10">
              Failed ({failedState.totalCount})
            </h3>
            <div className="space-y-2">
              {failedState.jobs.map((job) => (
                <div
                  key={job.jobId}
                  className="flex flex-col p-2 border rounded-md text-sm border-destructive/30 bg-destructive/5 hover:bg-destructive/10 transition-colors"
                >
                  <div className="flex items-center justify-between w-full">
                    <div className="flex items-center gap-2">
                      <Badge
                        variant="destructive"
                        className="font-normal uppercase tracking-wider text-[10px]"
                      >
                        {getStatusLabel(job.status)}
                      </Badge>
                      <span className="font-mono font-medium">
                        {job.stockCode}
                      </span>
                    </div>
                    <span className="text-muted-foreground text-xs font-normal">
                      {formatTimestamp(job.completedAt)}
                    </span>
                  </div>
                  {job.errorMessage && (
                    <p className="mt-1 text-[11px] text-red-600/80 dark:text-red-400/80 line-clamp-2 italic pl-1 border-l-2 border-red-500/20 uplift:border-destructive/20 uplift:text-destructive/80">
                      {job.errorMessage}
                    </p>
                  )}
                </div>
              ))}

              {/* Observer target for failed jobs */}
              <div
                ref={failedObserverTarget}
                className="h-4 w-full flex justify-center py-4"
              >
                {failedState.isLoadingMore && (
                  <LoaderCircle className="h-4 w-4 animate-spin text-muted-foreground" />
                )}
                {!failedState.hasMore && failedState.jobs.length > 0 && (
                  <span className="text-[10px] text-muted-foreground italic">
                    End of list
                  </span>
                )}
              </div>
            </div>
          </div>
        )}

        {activeState.jobs.length === 0 &&
          completedState.jobs.length === 0 &&
          failedState.jobs.length === 0 && (
            <div className="text-center text-sm text-muted-foreground py-12">
              No enrichment jobs found
            </div>
          )}
      </CardContent>
    </Card>
  );
}
