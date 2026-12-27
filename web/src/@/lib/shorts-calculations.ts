import { type TimeSeriesData } from "~/gen/stocks/v1alpha1/stocks_pb";

export type TimePeriod = "1m" | "3m" | "6m" | "1y";

/** Plain serializable stock data (no protobuf bigint fields) */
export interface SerializableStock {
  productCode: string;
  name: string;
  latestShortPosition: number;
  points: Array<{ shortPosition: number }>;
}

type StockWithChange = SerializableStock & { change: number };
type StockWithVolatility = SerializableStock & { volatility: number };

export interface MoversData {
  mostShorted: Array<StockWithChange>;
  biggestGainers: Array<StockWithChange>;
  biggestLosers: Array<StockWithChange>;
  mostVolatile: Array<StockWithVolatility>;
}

/** A protobuf timestamp, or the ISO string that the edge read answers with, in milliseconds. */
function getTimestampMs(timestamp: unknown): number {
  if (typeof timestamp === "string") return Date.parse(timestamp) || 0;
  const { seconds, nanos } = (timestamp ?? {}) as { seconds?: bigint; nanos?: number };
  return Number(seconds ?? 0) * 1000 + Number(nanos ?? 0) / 1000000;
}

/**
 * The change over a period: the latest position less the period's first, in percentage points.
 * The /top table's Change column is the same sum. This used to compare the mean of the first and
 * the last 40 reports, which share most of a three-month period's 63.
 */
export function periodChange(
  inOrder: ReadonlyArray<{ shortPosition: number }>,
  latest: number,
): number {
  return inOrder.length < 2 ? 0 : latest - inOrder[0]!.shortPosition;
}

/** Convert a protobuf TimeSeriesData to a plain serializable object */
function toSerializable(stock: TimeSeriesData): SerializableStock {
  return {
    productCode: stock.productCode ?? "",
    name: stock.name ?? "",
    latestShortPosition: stock.latestShortPosition ?? 0,
    points: (stock.points ?? []).map((p) => ({
      shortPosition: p.shortPosition,
    })),
  };
}

/** The most shorted stocks, and those whose short position rose, fell and ranged most. */
export function calculateMovers(data: TimeSeriesData[]): MoversData {
  const withChange = data.map((stock): StockWithChange => {
    const inOrder = [...(stock.points ?? [])].sort(
      (a, b) => getTimestampMs(a.timestamp) - getTimestampMs(b.timestamp),
    );
    return {
      ...toSerializable(stock),
      change: periodChange(inOrder, stock.latestShortPosition ?? 0),
    };
  });

  const mostVolatile = data
    .map((stock): StockWithVolatility => {
      const positions = (stock.points ?? []).map((point) => point.shortPosition);
      return {
        ...toSerializable(stock),
        volatility: positions.length > 0 ? Math.max(...positions) - Math.min(...positions) : 0,
      };
    })
    .sort((a, b) => b.volatility - a.volatility)
    .slice(0, 10);

  return {
    mostShorted: [...withChange].sort((a, b) => b.latestShortPosition - a.latestShortPosition),
    // A fall is no "biggest increase", however few stocks rose.
    biggestGainers: withChange
      .filter(({ change }) => change > 0)
      .sort((a, b) => b.change - a.change)
      .slice(0, 10),
    biggestLosers: withChange
      .filter(({ change }) => change < 0)
      .sort((a, b) => a.change - b.change)
      .slice(0, 10),
    mostVolatile,
  };
}

// Locale-aware number formatters for Australian English
const percentFormatter = new Intl.NumberFormat("en-AU", {
  style: "decimal",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const signedPercentFormatter = new Intl.NumberFormat("en-AU", {
  style: "decimal",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
  signDisplay: "always",
});

/**
 * Format a number as a percentage string (locale-aware)
 */
export function formatPercentage(value: number): string {
  return `${percentFormatter.format(value)}%`;
}

/**
 * Format a change value with sign (locale-aware)
 */
export function formatChange(value: number): string {
  // Rounded first: a change under a hundredth is "+0.00%", not "-0.00%".
  return `${signedPercentFormatter.format(Math.round(value * 100) / 100 + 0)}%`;
}

/**
 * Format a large number with locale-aware grouping
 */
export function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-AU").format(value);
}

/**
 * Format currency in AUD
 */
export function formatCurrency(value: number): string {
  return new Intl.NumberFormat("en-AU", {
    style: "currency",
    currency: "AUD",
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}

/**
 * Format a date for display (locale-aware)
 */
export function formatDate(date: Date | number): string {
  return new Intl.DateTimeFormat("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

/**
 * Period labels for display
 */
export const PERIOD_LABELS: Record<TimePeriod, string> = {
  "1m": "1 Month",
  "3m": "3 Months",
  "6m": "6 Months",
  "1y": "1 Year",
};
