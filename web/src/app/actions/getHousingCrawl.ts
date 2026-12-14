"use server";

import { cache } from "react";
import { SHORTS_API_URL } from "./config";
import { retryWithBackoff } from "@/lib/retry";
import { requireAdmin } from "~/server/admin";
import { internalServiceSecret } from "~/server/internal-service-secret";

/** Canonical read returned by GET /api/admin/housing-crawl. Null sections are
 * unavailable; an available empty section remains an empty array/object. */
export interface HousingCrawlStatus {
  generated_at: string;
  complete: boolean;
  sources: HousingCrawlSource[];
  notes: string[];
  rigs: HousingRig[] | null;
  queue: HousingQueue | null;
  coverage: HousingCoverage | null;
  ingest: HousingIngest | null;
  schedules: HousingSchedule[] | null;
}

export interface HousingCrawlSource {
  name: string;
  status: "available" | "degraded" | "unconfigured" | "unknown";
  detail: string;
}

export interface HousingRig {
  rig_id: string;
  version?: string;
  liveness?: string;
  last_heartbeat_at?: string;
  server_time?: string;
  state?: string;
  collector?: HousingCollector | null;
  env: HousingRigEnvironment;
  drain_enabled?: boolean | null;
  drain_hold?: string;
  drain_next_run_at?: string;
  drain_retry_at?: string;
  last_drain?: HousingDrain | null;
  in_flight?: HousingInFlight | null;
  portals: HousingPortal[];
  portals_state: string;
  alarm?: unknown;
  ingest: HousingRigIngest;
}

export interface HousingCollector {
  revision?: string;
  modified?: boolean | null;
  drift?: string;
}

export interface HousingRigEnvironment {
  chrome?: string;
  driver?: string;
}

export interface HousingCrawlCounts {
  claimed: number;
  succeeded: number;
  failed: number;
  deferred: number;
  blocked: number;
  listings: number;
}

export interface HousingDrain {
  outcome: string;
  exit_code: number;
  finished_at?: string;
  dry_run?: boolean | null;
  counts: HousingCrawlCounts;
}

export interface HousingInFlight {
  job?: string;
  phase?: string;
  round: number;
  last_progress_at?: string;
  counts: HousingCrawlCounts;
}

export interface HousingPortal {
  source: string;
  state: string;
  status: string;
  blocked?: boolean | null;
  consecutive_blocked: number;
  backoff_seconds: number;
  open_until?: string;
  updated_at?: string;
}

export interface HousingRigIngest {
  probe?: string;
  last_ok_at?: string;
  last_error_code?: string;
}

export interface HousingQueue {
  measure: "queue_rows";
  current_catalog: false;
  by_status_source: HousingQueueCount[];
}

export interface HousingQueueCount {
  status: string;
  source: string;
  count: number;
}

export interface HousingCoverage {
  observed_at: string;
  ttl_hours: number;
  catalog_total: number;
  observed: number;
  never_observed: number;
  fresh: number;
  stale: number;
  freshest_age_seconds: number | null;
  median_age_seconds: number | null;
  oldest_age_seconds: number | null;
  by_state: HousingStateCoverage[];
}

export interface HousingStateCoverage {
  state: string;
  catalog_total: number;
  observed: number;
  never_observed: number;
  fresh: number;
  stale: number;
}

export interface HousingIngest {
  dispatch_open: number | null;
  dispatch_expiring_within_24h: number | null;
  dispatch_expired: number | null;
  receipts_last_1h: HousingReceiptCount[] | null;
  receipts_last_24h: HousingReceiptCount[] | null;
  quarantine_last_24h: HousingQuarantineCount[] | null;
  latest_accepted_receipt_at: string | null;
  finalize_watermark: string | null;
  finalize_updated_at: string | null;
}

export interface HousingReceiptCount {
  source: string;
  applied_status: string;
  count: number;
}

export interface HousingQuarantineCount {
  reason: string;
  count: number;
}

export interface HousingSchedule {
  name: string;
  state: string;
  schedule_human?: string;
  last_attempt_at?: string;
  last_status?: string;
}

export type HousingCrawlResult =
  | { data: HousingCrawlStatus; error: null }
  | { data: null; error: string };

const HOUSING_CRAWL_TIMEOUT_MS = 20_000;
const RETRY_OPTIONS = {
  maxRetries: 3,
  initialDelayMs: 500,
  maxDelayMs: 5000,
};

export const getHousingCrawl = cache(async (): Promise<HousingCrawlResult> => {
  // Server actions are addressable outside /admin middleware. Authenticate before
  // configuration is resolved; denials deliberately propagate to Next.js.
  await requireAdmin();
  let secret: string;
  try {
    secret = internalServiceSecret();
  } catch (error) {
    console.error("Housing crawl status configuration error:", error);
    return {
      data: null,
      error: "Housing crawl status is unavailable: INTERNAL_SERVICE_SECRET is not configured.",
    };
  }

  // One deadline covers every fetch attempt, response body read and retry sleep.
  // The shared signal lets retryWithBackoff cancel backoff as well as the fetch.
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), HOUSING_CRAWL_TIMEOUT_MS);
  try {
    const data = await retryWithBackoff<HousingCrawlStatus>(async () => {
      const response = await fetch(`${SHORTS_API_URL}/api/admin/housing-crawl`, {
        method: "GET",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${secret}`,
          "x-internal-secret": secret,
          "User-Agent": "Mozilla/5.0 (compatible; ShortedAdmin)",
        },
        cache: "no-store",
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`Failed to get housing crawl status: ${response.status}`);
      }
      return (await response.json()) as HousingCrawlStatus;
    }, { ...RETRY_OPTIONS, signal: controller.signal });
    return { data, error: null };
  } catch (error) {
    console.error("Failed to get housing crawl status:", error);
    return { data: null, error: "Housing crawl status is unavailable." };
  } finally {
    clearTimeout(timer);
  }
});
