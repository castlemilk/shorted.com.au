import {
  buildApiUrl,
  SHORTS_API_URL,
  serverFetchOutsideNextCache,
  skipForBuild,
} from "./config";
import { sharedRead } from "./shared-read";
import { STOCK_PAGE_CACHE_SECONDS } from "./stockPageCache";

export interface RbaCashRateSnapshot {
  ratePct: number;
  asOf: string;
}

const RBA_SERIES_KEY = "rates.cash_rate_target.aus";

async function fetchLatestRbaCashRate(): Promise<RbaCashRateSnapshot> {
  const response = await serverFetchOutsideNextCache(
    buildApiUrl(
      SHORTS_API_URL,
      "/shorts.v1alpha1.EconomyService/GetEconomicSeries",
    ),
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Connect-Protocol-Version": "1",
      },
      body: JSON.stringify({
        seriesKeys: [RBA_SERIES_KEY],
        limit: 1,
      }),
    },
  );
  if (!response.ok) {
    throw new Error(`GetEconomicSeries returned ${response.status}`);
  }
  const data = (await response.json()) as {
    series?: Array<{
      info?: { seriesKey?: string };
      observations?: Array<{ date?: string; value?: number }>;
    }>;
  };
  const match = data.series?.find((s) => s.info?.seriesKey === RBA_SERIES_KEY);
  const obs = match?.observations?.[match.observations.length - 1];
  if (!obs || typeof obs.value !== "number" || !Number.isFinite(obs.value)) {
    throw new Error("GetEconomicSeries returned no RBA cash rate observation");
  }
  return {
    ratePct: obs.value,
    asOf: typeof obs.date === "string" ? obs.date.slice(0, 10) : "",
  };
}

/**
 * Latest RBA cash rate target, cached once globally for 24h via `sharedRead`
 * (matching `STOCK_PAGE_CACHE_SECONDS`) so stock tabs keep `revalidate = 86400`.
 * Degrades cleanly to `null` on failure or during static build shells.
 */
export async function getLatestRbaCashRate(): Promise<RbaCashRateSnapshot | null> {
  if (skipForBuild()) return null;
  try {
    return await sharedRead(
      ["rba-cash-rate-latest", "v1"],
      STOCK_PAGE_CACHE_SECONDS,
      fetchLatestRbaCashRate,
    );
  } catch {
    return null;
  }
}
