"use server";

import { cache } from "react";
import { SHORTS_API_URL } from "./config";
import { retryWithBackoff } from "@/lib/retry";
import { requireAdmin } from "~/server/admin";
import { internalServiceSecret } from "~/server/internal-service-secret";

export interface DataFreshnessDataset {
  dataset: string;
  category: string;
  row_count: number;
  latest_date: string;
  age_days: number | null;
  sla_days: number;
  optional: boolean;
  status: "ok" | "stale" | "critical" | "missing";
}

export interface DataFreshnessAnomaly {
  anomaly: string;
  count: number;
  sample: string;
}

export interface DataFreshnessSummary {
  total: number;
  ok: number;
  stale: number;
  critical: number;
  missing: number;
  anomalies: number;
}

export interface DataFreshnessReport {
  generated_at: string;
  status: "healthy" | "degraded" | "critical";
  summary: DataFreshnessSummary;
  datasets: DataFreshnessDataset[];
  anomalies: DataFreshnessAnomaly[];
}

export type DataFreshnessResult =
  | { data: DataFreshnessReport; error: null }
  | { data: null; error: string };

const DATA_FRESHNESS_TIMEOUT_MS = 15_000;
const RETRY_OPTIONS = {
  maxRetries: 2,
  initialDelayMs: 400,
  maxDelayMs: 2500,
};

export const getDataFreshness = cache(async (): Promise<DataFreshnessResult> => {
  await requireAdmin();
  let secret: string;
  try {
    secret = internalServiceSecret();
  } catch (error) {
    console.error("Data freshness configuration error:", error);
    return {
      data: null,
      error: "Dataset freshness is unavailable: INTERNAL_SERVICE_SECRET is not configured.",
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DATA_FRESHNESS_TIMEOUT_MS);
  try {
    const data = await retryWithBackoff<DataFreshnessReport>(
      async () => {
        const response = await fetch(`${SHORTS_API_URL}/api/admin/data-freshness`, {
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
          throw new Error(`Failed to get dataset freshness: ${response.status}`);
        }
        return (await response.json()) as DataFreshnessReport;
      },
      { ...RETRY_OPTIONS, signal: controller.signal },
    );
    return { data, error: null };
  } catch (error) {
    console.error("Failed to get dataset freshness:", error);
    return { data: null, error: "Dataset freshness is unavailable." };
  } finally {
    clearTimeout(timer);
  }
});
