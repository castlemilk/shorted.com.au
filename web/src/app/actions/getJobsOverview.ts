"use server";

import { cache } from "react";
import { SHORTS_API_URL } from "./config";
import { retryWithBackoff } from "@/lib/retry";
import { requireAdmin } from "~/server/admin";

/**
 * Unified status of a single scheduled async job, as reported by the backend
 * /api/admin/jobs endpoint (which reads Cloud Run Job executions + Cloud
 * Scheduler triggers directly). Mirrors jobmonitor.JobStatus in Go.
 */
/** One Cloud Scheduler trigger pointing at a job. A job can have several. */
export interface JobTrigger {
  name: string;
  schedule: string;
  scheduleHuman: string;
  /** ENABLED | PAUSED | CLUSTER (moved to the omega cluster; runs from Telesis). */
  state: string;
  lastAttemptAt: string;
  /** succeeded | failed | never; a CLUSTER trigger also running | missed | unknown. */
  lastStatus: string;
  /** Set on a CLUSTER trigger only. */
  runner?: string;
  monitorStatus?: string;
  nextExpectedAt?: string;
  lastSuccessAt?: string;
  lastMessage?: string;
}

/** A per-run volume metric from a job's own bookkeeping (sync_status). */
export interface JobRecordCount {
  label: string;
  count: number;
}

export interface JobStatus {
  name: string;
  displayName: string;
  category: string;
  // "job" = Cloud Run Job, "service" = Cloud Scheduler-triggered HTTP service,
  // "rig" = Mac-based residential housing crawl (self-reported via crawl_run_status,
  // migration 000089 — jobmonitor is GCP-only and can't see an off-Cloud-Run job).
  type: "job" | "service" | "rig" | "scheduler";
  /** Cloud Run region ("" for rig/service rows). */
  region?: string;
  schedule: string;
  scheduleHuman: string;
  schedulerState: string; // ENABLED | PAUSED | CLUSTER | ""
  /** Every scheduler trigger for this job; schedule* above is the primary one. */
  triggers?: JobTrigger[];
  lastRunAt: string; // RFC3339 or ""
  lastRunStatus: string; // succeeded | failed | running | unknown | never
  lastSuccessAt: string;
  durationSeconds: number;
  succeededCount: number;
  failedCount: number;
  runningCount: number;
  executionName: string;
  message: string;
  /** Static operator context from the jobmonitor catalog (run-independent). */
  note?: string;
  /** Deployed but deliberately unscheduled (superseded). Never alarms. */
  retired?: boolean;
  logUri: string;
  /** Cadence-derived ceiling on the gap between successful runs. */
  expectedMaxGapSeconds?: number;
  /** How far past that ceiling the last success is (0/absent = fine). */
  overdueBySeconds?: number;
  records?: JobRecordCount[];
  lastAttemptAt: string;
  // "overdue" = last run SUCCEEDED but is older than the cadence allows, i.e. a
  // scheduled run silently didn't happen. Distinct from "warning" (paused/stuck).
  health: "ok" | "running" | "overdue" | "warning" | "critical" | "unknown";
}

export interface JobsOverview {
  jobs: JobStatus[];
  /** true if the backend served last-known-good data after a transient error */
  stale: boolean;
  /** true if the request failed entirely (auth/network) */
  errored: boolean;
  /** true if one source failed while other job rows remain available. */
  incomplete: boolean;
  /** Fixed, source-safe explanations for incomplete data. */
  notes: string[];
}

interface JobsResponse {
  jobs?: JobStatus[];
  stale?: boolean;
  incomplete?: boolean;
  notes?: string[];
}

// Internal service secret for admin endpoints (same var used by subscription.ts).
const INTERNAL_SECRET = process.env.INTERNAL_SERVICE_SECRET ?? "dev-internal-secret";

const RETRY_OPTIONS = {
  maxRetries: 3,
  initialDelayMs: 500,
  maxDelayMs: 5000,
};

export const getJobsOverview = cache(async (): Promise<JobsOverview> => {
  // Admin-only: this leaks infra/job status + Cloud Run log URIs. Gate in-action
  // because server actions are addressable by action-id outside /admin middleware.
  await requireAdmin();
  try {
    const data = await retryWithBackoff<JobsResponse>(async () => {
      const response = await fetch(`${SHORTS_API_URL}/api/admin/jobs`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          // The backend admin endpoints require INTERNAL_SERVICE_SECRET. Send it
          // both as a bearer token and the x-internal-secret header the Go
          // middleware also accepts. A browser-like UA avoids the Cloudflare WAF
          // blocking the bare server-side fetch.
          Authorization: `Bearer ${INTERNAL_SECRET}`,
          "x-internal-secret": INTERNAL_SECRET,
          "User-Agent": "Mozilla/5.0 (compatible; ShortedAdmin)",
        },
        cache: "no-store",
      });

      if (!response.ok) {
        throw new Error(`Failed to get jobs overview: ${response.status}`);
      }

      return (await response.json()) as JobsResponse;
    }, RETRY_OPTIONS);

    return {
      jobs: data.jobs ?? [],
      stale: data.stale ?? false,
      errored: false,
      incomplete: data.incomplete ?? false,
      notes: data.notes ?? [],
    };
  } catch (err) {
    console.error("Failed to get jobs overview:", err);
    return { jobs: [], stale: false, errored: true, incomplete: false, notes: [] };
  }
});
