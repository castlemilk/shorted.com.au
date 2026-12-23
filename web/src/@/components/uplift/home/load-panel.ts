import { fetchStockDataClient } from "~/@/lib/client-api";
import { getHistoricalData } from "~/@/lib/stock-data-service";
import { seriesDates, toHomeRow } from "~/@/lib/uplift/home-shorts";

/** Three months of a stock, or null when either half is missing: half a chart misleads. */
export async function loadPanel(code: string) {
  const [prices, short] = await Promise.all([
    getHistoricalData(code, "3m"),
    fetchStockDataClient(code, "3m"),
  ]);
  if (!short) return null;
  const { series } = toHomeRow(short, 0);
  const dates = seriesDates(series);
  const days = prices
    .filter(({ close }) => close > 0)
    .map(({ date, close, volume }) => ({ date, close, volume: volume || 0 }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
  const reports = series.values.map((pct, i) => ({ date: dates[i]!, pct }));
  return days.length > 1 && reports.length > 1 ? { days, reports } : null;
}
