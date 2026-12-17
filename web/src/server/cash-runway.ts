import {
  buildApiUrl,
  getServerShortsApiUrl,
  skipForBuild,
} from "~/app/actions/config";

export type AppendixFormType = "appendix_4c" | "appendix_5b";

export interface AppendixCashRunwayRow {
  stockCode: string;
  companyName: string;
  industry: string;
  formType: AppendixFormType;
  quarterEndDate: string;
  announcementDate: string;
  announcementHeadline: string;
  sourceUrl: string;
  netOperatingCashFlowAud: number | null;
  cashAndEquivalentsAud: number | null;
  unusedFinancingAud: number | null;
  totalAvailableFundingAud: number | null;
  estimatedQuartersFunding: number | null;
  isCashFlowPositive: boolean | null;
  currency: string;
  unitMultiplier: number;
  shortPercent: number | null;
}

export interface CashRunwayApiResponse {
  count: number;
  items: AppendixCashRunwayRow[];
  source?: string;
}

export interface CashRunwayFeedResult {
  items: AppendixCashRunwayRow[];
  source: string;
  ok: boolean;
}

const DEFAULT_SOURCE =
  "ASX Appendix 4C / 5B Quarterly Cash Flow Reports & ASIC Short Positions";
const REQUEST_TIMEOUT_MS = 3000;

export async function fetchCashRunwayFeed(opts?: {
  limit?: number;
  stock?: string;
}): Promise<CashRunwayFeedResult> {
  if (skipForBuild()) {
    return { items: [], source: DEFAULT_SOURCE, ok: true };
  }

  const endpoint = getServerShortsApiUrl();
  if (!endpoint) {
    return { items: [], source: DEFAULT_SOURCE, ok: false };
  }

  const limit = Math.min(250, Math.max(1, Math.trunc(opts?.limit ?? 250)));
  const qs = new URLSearchParams({ limit: String(limit) });
  const stock = opts?.stock?.trim().toUpperCase();
  if (stock) {
    qs.set("stock", stock);
  }
  const url = buildApiUrl(endpoint, `/api/v1/cash-runway?${qs.toString()}`);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      next: { revalidate: 3600 },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { items: [], source: DEFAULT_SOURCE, ok: false };
    }
    const parsed = (await res.json()) as Partial<CashRunwayApiResponse> | null;
    const items = Array.isArray(parsed?.items) ? parsed.items : [];
    const source =
      typeof parsed?.source === "string" && parsed.source.trim().length > 0
        ? parsed.source.trim()
        : DEFAULT_SOURCE;
    return { items, source, ok: true };
  } catch {
    return { items: [], source: DEFAULT_SOURCE, ok: false };
  } finally {
    clearTimeout(timer);
  }
}
