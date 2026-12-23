import { createConnectTransport } from "@connectrpc/connect-web";
import { createClient } from "@connectrpc/connect";
import { unstable_cache } from "next/cache";
import { StockService } from "~/gen/shorts/v1alpha1/stock_pb";
import type { DayBar, DayValue } from "~/@/lib/home/report";
import { isIsoDay, isoDayOf } from "~/@/lib/home/series";
import { SERVER_SHORTS_API_URL, serverFetchOutsideNextCache } from "../config";
import { getStockData } from "../getStockData";
import { stockPageCacheTags } from "../stockPageCache";

/** The home page's window (app/page.tsx). */
export const HOME_LEAD_REVALIDATE_SECONDS = 86400;
/** The lead panel's span. */
export const HOME_LEAD_PERIOD = "3M";
const PRICES_TIMEOUT_MS = 4000;

function stockClient() {
  return createClient(
    StockService,
    createConnectTransport({
      fetch: serverFetchOutsideNextCache,
      baseUrl: SERVER_SHORTS_API_URL,
    }),
  );
}

/**
 * The lead stock's daily closes and volumes over three months, held for the
 * home page's window under the stock's tags (the sync's ping for that stock
 * re-reads it). Prices are end of day and no ping reaches `/` on a price
 * sweep, so the panel is as old as the page's last regeneration. A failed or
 * empty answer throws inside the cache; this function then answers null.
 */
export async function getHomeLeadPrices(code: string): Promise<DayBar[] | null> {
  const productCode = code.trim().toUpperCase();
  try {
    return await unstable_cache(
      async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), PRICES_TIMEOUT_MS);
        try {
          const response = await stockClient().getStockPrices(
            { productCode, period: HOME_LEAD_PERIOD },
            { signal: controller.signal, timeoutMs: PRICES_TIMEOUT_MS },
          );
          const bars = (response.points ?? [])
            .filter((point) => isIsoDay(point.date))
            .map((point) => {
              const volume = Number(point.volume);
              return {
                date: point.date,
                close: point.close,
                volume: Number.isFinite(volume) ? volume : null,
              };
            });
          if (bars.length === 0) throw new Error(`no prices for ${productCode}`);
          return bars;
        } finally {
          clearTimeout(timer);
        }
      },
      ["home-lead-prices", productCode, HOME_LEAD_PERIOD, "v1"],
      {
        revalidate: HOME_LEAD_REVALIDATE_SECONDS,
        tags: stockPageCacheTags("home-lead-prices", productCode),
      },
    )();
  } catch (err) {
    console.warn(`[home] lead prices unavailable for ${productCode}:`, err);
    return null;
  }
}

/**
 * The lead stock's short interest over three months, through the stock page's
 * own cached read (86400, the stock's tags). Null on failure or no points.
 */
export async function getHomeLeadShorts(code: string): Promise<DayValue[] | null> {
  const data = await getStockData(code.trim().toUpperCase(), HOME_LEAD_PERIOD);
  const points: DayValue[] = [];
  for (const point of data?.points ?? []) {
    const date = isoDayOf(point?.timestamp);
    const value = point?.shortPosition;
    if (date && typeof value === "number" && Number.isFinite(value)) {
      points.push({ date, value });
    }
  }
  return points.length > 0 ? points : null;
}
