import {
  buildApiUrl,
  getServerShortsApiUrl,
  serverFetchOutsideNextCache,
  skipForBuild,
} from "~/app/actions/config";

export interface GrossShortSaleItem {
  reportDate: string;
  stockCode: string;
  companyName: string;
  industry: string;
  productClass: string;
  grossShortSales: number;
  issuedCapital: number | null;
  grossShortPct: number | null;
  asicNetShortPct: number | null;
  asicReportDate: string | null;
  source: string;
  sourceUrl?: string;
}

export interface GrossShortSalesSnapshot {
  ok: boolean;
  reportDate: string | null;
  count: number;
  items: GrossShortSaleItem[];
  methodology: string;
}

export const DEFAULT_GROSS_SHORTS_METHODOLOGY =
  "ASX T+1 Daily Gross Short Sales measure daily gross short-sale turnover before intraday covering or netting. ASIC T+4 aggregate short interest measures net open short positions four trading days later. Unreported figures are shown as unavailable (—), never zero.";

const REQUEST_TIMEOUT_MS = 3000;

function emptySnapshot(ok = false): GrossShortSalesSnapshot {
  return {
    ok,
    reportDate: null,
    count: 0,
    items: [],
    methodology: DEFAULT_GROSS_SHORTS_METHODOLOGY,
  };
}

function asNullableNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  return value;
}

function asNullableString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function parseItem(raw: unknown): GrossShortSaleItem | null {
  if (typeof raw !== "object" || raw === null) return null;
  const rec = raw as Record<string, unknown>;
  const stockCode =
    typeof rec.stockCode === "string" ? rec.stockCode.trim().toUpperCase() : "";
  if (!stockCode) return null;

  const grossShortSales =
    typeof rec.grossShortSales === "number" &&
    Number.isFinite(rec.grossShortSales) &&
    rec.grossShortSales >= 0
      ? rec.grossShortSales
      : 0;

  return {
    reportDate: typeof rec.reportDate === "string" ? rec.reportDate : "",
    stockCode,
    companyName: typeof rec.companyName === "string" ? rec.companyName : "",
    industry: typeof rec.industry === "string" ? rec.industry : "",
    productClass:
      typeof rec.productClass === "string" && rec.productClass.trim()
        ? rec.productClass.trim()
        : "ORDINARY",
    grossShortSales,
    issuedCapital: asNullableNumber(rec.issuedCapital),
    grossShortPct: asNullableNumber(rec.grossShortPct),
    asicNetShortPct: asNullableNumber(rec.asicNetShortPct),
    asicReportDate: asNullableString(rec.asicReportDate),
    source:
      typeof rec.source === "string" && rec.source.trim()
        ? rec.source.trim()
        : "asx-gross-short-sales",
    ...(typeof rec.sourceUrl === "string" && rec.sourceUrl.trim()
      ? { sourceUrl: rec.sourceUrl.trim() }
      : {}),
  };
}

export async function fetchLatestGrossShortSales(options?: {
  limit?: number;
  minGrossPct?: number;
  stock?: string;
}): Promise<GrossShortSalesSnapshot> {
  if (skipForBuild()) {
    return emptySnapshot(true);
  }

  const endpoint = getServerShortsApiUrl();
  if (!endpoint) {
    return emptySnapshot();
  }

  const params = new URLSearchParams();
  if (typeof options?.limit === "number" && Number.isFinite(options.limit)) {
    const clamped = Math.max(1, Math.min(250, Math.trunc(options.limit)));
    params.set("limit", String(clamped));
  }
  if (
    typeof options?.minGrossPct === "number" &&
    Number.isFinite(options.minGrossPct) &&
    options.minGrossPct > 0
  ) {
    params.set("minGrossPct", String(options.minGrossPct));
  }
  if (options?.stock?.trim()) {
    params.set("stock", options.stock.trim().toUpperCase());
  }

  const qs = params.toString();
  const path = qs
    ? `/api/v1/gross-short-sales?${qs}`
    : "/api/v1/gross-short-sales";

  let targetUrl: string;
  try {
    targetUrl = buildApiUrl(endpoint, path);
  } catch {
    return emptySnapshot();
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await serverFetchOutsideNextCache(targetUrl, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) {
      return emptySnapshot();
    }
    const payload = (await res.json()) as Record<string, unknown> | null;
    if (!payload || typeof payload !== "object") {
      return emptySnapshot();
    }

    const rawItems = Array.isArray(payload.items) ? payload.items : [];
    const items: GrossShortSaleItem[] = [];
    for (const raw of rawItems) {
      const parsed = parseItem(raw);
      if (parsed) items.push(parsed);
    }

    const reportDate = asNullableString(payload.reportDate);
    const methodology =
      asNullableString(payload.methodology) ?? DEFAULT_GROSS_SHORTS_METHODOLOGY;

    return {
      ok: true,
      reportDate,
      count: items.length,
      items,
      methodology,
    };
  } catch {
    return emptySnapshot();
  } finally {
    clearTimeout(timer);
  }
}
