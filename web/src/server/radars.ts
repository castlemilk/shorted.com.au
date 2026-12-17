import {
  buildApiUrl,
  getServerShortsApiUrl,
  serverFetchOutsideNextCache,
  skipForBuild,
} from "~/app/actions/config";

export interface SqueezeRadarRow {
  stockCode: string;
  companyName: string;
  industry: string;
  shortPercent: number;
  reportedShortPositions: number;
  latestShortDate: string | null;
  avgDailyVolume20d: number | null;
  daysToCover: number | null;
  latestCloseAud: number | null;
  grossShortPctT1: number | null;
  estimatedQuartersFunding: number | null;
  isCashFlowPositive: boolean | null;
  insiderBuys90d: number;
  insiderSells90d: number;
}

export interface SqueezeRadarFeedResult {
  ok: boolean;
  count: number;
  items: SqueezeRadarRow[];
  methodology: string;
}

export type CapitalRaisingType =
  | "placement"
  | "spp"
  | "entitlement_offer"
  | "appendix_3b"
  | "trading_halt_raising";

export interface CapitalRaisingRow {
  stockCode: string;
  companyName: string;
  industry: string;
  announcementDate: string;
  headline: string;
  raisingType: CapitalRaisingType;
  isPriceSensitive: boolean;
  sourceUrl?: string;
  shortPercent: number | null;
  estimatedQuartersFunding: number | null;
  isCashFlowPositive: boolean | null;
}

export interface CapitalRaisingsFeedResult {
  ok: boolean;
  count: number;
  items: CapitalRaisingRow[];
  methodology: string;
}

const DEFAULT_SQUEEZE_METHODOLOGY =
  "Days-to-Cover divides ASIC T+4 reported short shares by 20-trading-day average ASX volume. Missing or zero trading volume keeps Days-to-Cover unavailable (—), never zero. Insider buy/sell counts cover Appendix 3Y filings from the trailing 90 days.";

const DEFAULT_RAISINGS_METHODOLOGY =
  "Deterministically classified from price-sensitive ASX announcements (Placements, Share Purchase Plans, Entitlement Offers, Appendix 3B proposed issues, and capital-raising halts) joined with ASIC T+4 short interest and Appendix 4C/5B cash runway.";

const REQUEST_TIMEOUT_MS = 5000;

function asNullableNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function asNullableString(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t : null;
}

function asNullableBoolean(v: unknown): boolean | null {
  return typeof v === "boolean" ? v : null;
}

export async function fetchSqueezeRadarFeed(opts?: {
  minShortPct?: number;
  limit?: number;
}): Promise<SqueezeRadarFeedResult> {
  if (skipForBuild()) {
    return { ok: true, count: 0, items: [], methodology: DEFAULT_SQUEEZE_METHODOLOGY };
  }
  const endpoint = getServerShortsApiUrl();
  if (!endpoint) {
    return { ok: false, count: 0, items: [], methodology: DEFAULT_SQUEEZE_METHODOLOGY };
  }

  const limit = Math.min(250, Math.max(1, Math.trunc(opts?.limit ?? 200)));
  const minShortPct = Math.max(0, opts?.minShortPct ?? 2);
  const url = buildApiUrl(
    endpoint,
    `/api/v1/squeeze-radar?minShortPct=${minShortPct}&limit=${limit}`,
  );

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  if (typeof timer.unref === "function") timer.unref();
  try {
    const res = await serverFetchOutsideNextCache(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, count: 0, items: [], methodology: DEFAULT_SQUEEZE_METHODOLOGY };
    }
    const body = (await res.json()) as {
      items?: unknown[];
      methodology?: string;
    };
    const items: SqueezeRadarRow[] = [];
    for (const raw of Array.isArray(body?.items) ? body.items : []) {
      if (typeof raw !== "object" || raw === null) continue;
      const r = raw as Record<string, unknown>;
      const stockCode = typeof r.stockCode === "string" ? r.stockCode.trim() : "";
      const shortPercent = asNullableNumber(r.shortPercent);
      const reportedShortPositions = asNullableNumber(r.reportedShortPositions);
      if (!stockCode || shortPercent === null || reportedShortPositions === null) continue;
      items.push({
        stockCode,
        companyName: typeof r.companyName === "string" && r.companyName.trim() ? r.companyName.trim() : stockCode,
        industry: typeof r.industry === "string" ? r.industry.trim() : "",
        shortPercent,
        reportedShortPositions,
        latestShortDate: asNullableString(r.latestShortDate),
        avgDailyVolume20d: asNullableNumber(r.avgDailyVolume20d),
        daysToCover: asNullableNumber(r.daysToCover),
        latestCloseAud: asNullableNumber(r.latestCloseAud),
        grossShortPctT1: asNullableNumber(r.grossShortPctT1),
        estimatedQuartersFunding: asNullableNumber(r.estimatedQuartersFunding),
        isCashFlowPositive: asNullableBoolean(r.isCashFlowPositive),
        insiderBuys90d: typeof r.insiderBuys90d === "number" ? Math.trunc(r.insiderBuys90d) : 0,
        insiderSells90d: typeof r.insiderSells90d === "number" ? Math.trunc(r.insiderSells90d) : 0,
      });
    }
    return {
      ok: true,
      count: items.length,
      items,
      methodology:
        typeof body?.methodology === "string" && body.methodology.trim()
          ? body.methodology.trim()
          : DEFAULT_SQUEEZE_METHODOLOGY,
    };
  } catch {
    return { ok: false, count: 0, items: [], methodology: DEFAULT_SQUEEZE_METHODOLOGY };
  } finally {
    clearTimeout(timer);
  }
}

const VALID_RAISING_TYPES = new Set<CapitalRaisingType>([
  "placement",
  "spp",
  "entitlement_offer",
  "appendix_3b",
  "trading_halt_raising",
]);

export async function fetchCapitalRaisingsFeed(opts?: {
  days?: number;
  limit?: number;
}): Promise<CapitalRaisingsFeedResult> {
  if (skipForBuild()) {
    return { ok: true, count: 0, items: [], methodology: DEFAULT_RAISINGS_METHODOLOGY };
  }
  const endpoint = getServerShortsApiUrl();
  if (!endpoint) {
    return { ok: false, count: 0, items: [], methodology: DEFAULT_RAISINGS_METHODOLOGY };
  }

  const limit = Math.min(250, Math.max(1, Math.trunc(opts?.limit ?? 200)));
  const days = Math.min(180, Math.max(1, Math.trunc(opts?.days ?? 90)));
  const url = buildApiUrl(
    endpoint,
    `/api/v1/capital-raisings?days=${days}&limit=${limit}`,
  );

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  if (typeof timer.unref === "function") timer.unref();
  try {
    const res = await serverFetchOutsideNextCache(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, count: 0, items: [], methodology: DEFAULT_RAISINGS_METHODOLOGY };
    }
    const body = (await res.json()) as {
      items?: unknown[];
      methodology?: string;
    };
    const items: CapitalRaisingRow[] = [];
    for (const raw of Array.isArray(body?.items) ? body.items : []) {
      if (typeof raw !== "object" || raw === null) continue;
      const r = raw as Record<string, unknown>;
      const stockCode = typeof r.stockCode === "string" ? r.stockCode.trim() : "";
      const announcementDate = typeof r.announcementDate === "string" ? r.announcementDate.trim() : "";
      const headline = typeof r.headline === "string" ? r.headline.trim() : "";
      const raisingType = r.raisingType as CapitalRaisingType;
      if (!stockCode || !announcementDate || !headline || !VALID_RAISING_TYPES.has(raisingType)) {
        continue;
      }
      items.push({
        stockCode,
        companyName: typeof r.companyName === "string" && r.companyName.trim() ? r.companyName.trim() : stockCode,
        industry: typeof r.industry === "string" ? r.industry.trim() : "",
        announcementDate,
        headline,
        raisingType,
        isPriceSensitive: Boolean(r.isPriceSensitive),
        sourceUrl: typeof r.sourceUrl === "string" ? r.sourceUrl.trim() : undefined,
        shortPercent: asNullableNumber(r.shortPercent),
        estimatedQuartersFunding: asNullableNumber(r.estimatedQuartersFunding),
        isCashFlowPositive: asNullableBoolean(r.isCashFlowPositive),
      });
    }
    return {
      ok: true,
      count: items.length,
      items,
      methodology:
        typeof body?.methodology === "string" && body.methodology.trim()
          ? body.methodology.trim()
          : DEFAULT_RAISINGS_METHODOLOGY,
    };
  } catch {
    return { ok: false, count: 0, items: [], methodology: DEFAULT_RAISINGS_METHODOLOGY };
  } finally {
    clearTimeout(timer);
  }
}
