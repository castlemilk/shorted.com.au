import { fetchStockClient } from "../actions/client/getStockDetails";
import { getHistoricalData } from "~/@/lib/stock-data-service";

/** What the squeeze calculator starts from, in the units its fields show. */
export interface SqueezeFigures {
  sharesM: number;
  /** Average volume a day over the last 20 trading days. */
  volumeM: number;
  price: number;
  shortPct: number;
  /** The last trading day in the average, as YYYY-MM-DD. */
  asOf: string;
}

const DAYS = 20;
/** Fewer days than this is a new or suspended listing, not an average. */
const FEWEST_DAYS = 5;

const figures = (value: number) => Number(value.toPrecision(4));

/** A stock's reported short position, last price and average volume. Throws without all of them. */
export async function loadSqueezeFigures(code: string): Promise<SqueezeFigures> {
  const [stock, history] = await Promise.all([fetchStockClient(code), getHistoricalData(code, "3m")]);
  const days = history
    .filter(({ close, volume }) => close > 0 && Number.isFinite(volume))
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(-DAYS);
  const last = days.at(-1);
  const volume = days.reduce((sum, day) => sum + day.volume, 0) / days.length;
  if (!stock || !(stock.reportedShortPositions > 0) || !last || days.length < FEWEST_DAYS || !(volume > 0)) {
    throw new Error(`${code} has no short position, price or volume to use`);
  }
  return {
    sharesM: figures(stock.reportedShortPositions / 1e6),
    volumeM: figures(volume / 1e6),
    price: figures(last.close),
    shortPct: figures(stock.percentageShorted),
    asOf: last.date,
  };
}
