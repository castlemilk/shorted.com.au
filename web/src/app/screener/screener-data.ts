import { create } from "@bufbuild/protobuf";
import {
  RangeFilterSchema,
  ScreenerFiltersSchema,
  type ScreenerFilters,
  type ScreenerStock,
} from "~/gen/shorts/v1alpha1/screener_pb";
import { industryLabel } from "~/@/lib/industry-placeholder";
import type { ScreenerPreset } from "./presets";
import type { FilterState } from "./screener-filters";

/**
 * The screener's request and its exports. Shared by the current screener and the uplift's.
 */

export function filtersToProto(f: FilterState): ScreenerFilters {
  const filters = create(ScreenerFiltersSchema, {
    industries: f.industries,
    hasDirectorBuys: f.hasDirectorBuys,
  });

  if (f.shortPctMin !== undefined || f.shortPctMax !== undefined) {
    filters.shortPct = create(RangeFilterSchema, {
      min: f.shortPctMin ?? 0,
      max: f.shortPctMax ?? 0,
      hasMin: f.shortPctMin !== undefined,
      hasMax: f.shortPctMax !== undefined,
    });
  }
  if (f.shortPctChangeMin !== undefined || f.shortPctChangeMax !== undefined) {
    filters.shortPctChange = create(RangeFilterSchema, {
      min: f.shortPctChangeMin ?? 0,
      max: f.shortPctChangeMax ?? 0,
      hasMin: f.shortPctChangeMin !== undefined,
      hasMax: f.shortPctChangeMax !== undefined,
    });
  }
  if (f.marketCapMin !== undefined || f.marketCapMax !== undefined) {
    filters.marketCap = create(RangeFilterSchema, {
      min: f.marketCapMin ?? 0,
      max: f.marketCapMax ?? 0,
      hasMin: f.marketCapMin !== undefined,
      hasMax: f.marketCapMax !== undefined,
    });
  }
  if (f.priceChange1mMin !== undefined || f.priceChange1mMax !== undefined) {
    filters.priceChange1m = create(RangeFilterSchema, {
      min: f.priceChange1mMin ?? 0,
      max: f.priceChange1mMax ?? 0,
      hasMin: f.priceChange1mMin !== undefined,
      hasMax: f.priceChange1mMax !== undefined,
    });
  }
  if (f.peRatioMin !== undefined || f.peRatioMax !== undefined) {
    filters.peRatio = create(RangeFilterSchema, {
      min: f.peRatioMin ?? 0,
      max: f.peRatioMax ?? 0,
      hasMin: f.peRatioMin !== undefined,
      hasMax: f.peRatioMax !== undefined,
    });
  }
  if (f.dividendYieldMin !== undefined || f.dividendYieldMax !== undefined) {
    filters.dividendYield = create(RangeFilterSchema, {
      min: f.dividendYieldMin ?? 0,
      max: f.dividendYieldMax ?? 0,
      hasMin: f.dividendYieldMin !== undefined,
      hasMax: f.dividendYieldMax !== undefined,
    });
  }
  if (f.netDirectorBuyMin !== undefined || f.netDirectorBuyMax !== undefined) {
    filters.netDirectorBuy = create(RangeFilterSchema, {
      min: f.netDirectorBuyMin ?? 0,
      max: f.netDirectorBuyMax ?? 0,
      hasMin: f.netDirectorBuyMin !== undefined,
      hasMax: f.netDirectorBuyMax !== undefined,
    });
  }
  if (f.avgSentimentMin !== undefined || f.avgSentimentMax !== undefined) {
    filters.avgSentiment = create(RangeFilterSchema, {
      min: f.avgSentimentMin ?? 0,
      max: f.avgSentimentMax ?? 0,
      hasMin: f.avgSentimentMin !== undefined,
      hasMax: f.avgSentimentMax !== undefined,
    });
  }
  if (f.daysToCoverMin !== undefined || f.daysToCoverMax !== undefined) {
    filters.daysToCover = create(RangeFilterSchema, {
      min: f.daysToCoverMin ?? 0,
      max: f.daysToCoverMax ?? 0,
      hasMin: f.daysToCoverMin !== undefined,
      hasMax: f.daysToCoverMax !== undefined,
    });
  }

  return filters;
}

export function presetToFilterState(preset: ScreenerPreset): FilterState {
  const f = preset.filters;
  return {
    shortPctMin: f.shortPct?.hasMin ? f.shortPct.min : undefined,
    shortPctMax: f.shortPct?.hasMax ? f.shortPct.max : undefined,
    shortPctChangeMin: f.shortPctChange?.hasMin
      ? f.shortPctChange.min
      : undefined,
    shortPctChangeMax: f.shortPctChange?.hasMax
      ? f.shortPctChange.max
      : undefined,
    marketCapMin: f.marketCap?.hasMin ? f.marketCap.min : undefined,
    marketCapMax: f.marketCap?.hasMax ? f.marketCap.max : undefined,
    priceChange1mMin: f.priceChange1m?.hasMin
      ? f.priceChange1m.min
      : undefined,
    priceChange1mMax: f.priceChange1m?.hasMax
      ? f.priceChange1m.max
      : undefined,
    peRatioMin: f.peRatio?.hasMin ? f.peRatio.min : undefined,
    peRatioMax: f.peRatio?.hasMax ? f.peRatio.max : undefined,
    dividendYieldMin: f.dividendYield?.hasMin
      ? f.dividendYield.min
      : undefined,
    dividendYieldMax: f.dividendYield?.hasMax
      ? f.dividendYield.max
      : undefined,
    netDirectorBuyMin: f.netDirectorBuy?.hasMin
      ? f.netDirectorBuy.min
      : undefined,
    netDirectorBuyMax: f.netDirectorBuy?.hasMax
      ? f.netDirectorBuy.max
      : undefined,
    avgSentimentMin: f.avgSentiment?.hasMin ? f.avgSentiment.min : undefined,
    avgSentimentMax: f.avgSentiment?.hasMax ? f.avgSentiment.max : undefined,
    daysToCoverMin: f.daysToCover?.hasMin ? f.daysToCover.min : undefined,
    daysToCoverMax: f.daysToCover?.hasMax ? f.daysToCover.max : undefined,
    industries: [...f.industries],
    hasDirectorBuys: f.hasDirectorBuys,
  };
}

export const SCREENER_CSV_HEADERS: Record<string, string> = {
  stockCode: "Stock Code",
  companyName: "Company Name",
  shortPct: "Short %",
  daysToCover: "Days to Cover",
  shortPctChange4w: "4W Change",
  priceChange1m: "1M Price Change",
  marketCap: "Market Cap",
  peRatio: "P/E",
  dividendYield: "Yield",
  netDirectorBuyValue: "Director Buys",
  avgSentiment: "Sentiment",
  industry: "Industry",
};

export function screenerRowsToPlain(stocks: ScreenerStock[]): Record<string, unknown>[] {
  return stocks.map((s) => ({
    stockCode: s.stockCode,
    companyName: s.companyName,
    shortPct: s.shortPct.toFixed(2),
    daysToCover: s.daysToCover > 0 ? s.daysToCover.toFixed(1) : "",
    shortPctChange4w: s.shortPctChange4w.toFixed(2),
    priceChange1m: s.priceChange1m.toFixed(2),
    marketCap: s.marketCap > 0 ? s.marketCap : "",
    peRatio: s.peRatio > 0 ? s.peRatio.toFixed(1) : "",
    dividendYield: s.dividendYield > 0 ? s.dividendYield.toFixed(2) : "",
    netDirectorBuyValue: s.netDirectorBuyValue !== 0 ? s.netDirectorBuyValue : "",
    avgSentiment: s.newsCount30d > 0 ? s.avgSentiment.toFixed(2) : "",
    industry: industryLabel(s.industry),
  }));
}

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.setAttribute("href", url);
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadJSON(stocks: ScreenerStock[], filename: string) {
  const rows = screenerRowsToPlain(stocks);
  downloadBlob(JSON.stringify(rows, null, 2), filename, "application/json");
}

export function downloadYAML(stocks: ScreenerStock[], filename: string) {
  const rows = screenerRowsToPlain(stocks);
  const lines: string[] = [];
  for (const row of rows) {
    lines.push(`- stockCode: "${String(row.stockCode)}"`);
    for (const [key, val] of Object.entries(row)) {
      if (key === "stockCode") continue;
      const strVal = val === "" || val === null || val === undefined ? '""' : typeof val === "string" && val.includes(",") ? `"${val}"` : String(val);
      lines.push(`  ${key}: ${strVal}`);
    }
  }
  downloadBlob(lines.join("\n"), filename, "text/yaml");
}
