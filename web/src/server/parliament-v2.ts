import {
  buildApiUrl,
  getServerShortsApiUrl,
  serverFetchOutsideNextCache,
  skipForBuild,
} from "~/app/actions/config";
import { CACHE_KEYS, POLITICIANS_TTL, getCached, setCached } from "@/lib/kv-cache";
import type {
  GiftHolderKey,
  GiftThemeKey,
  PoliticianGiftEntryRow,
  PoliticianGiftHolderCountRow,
  PoliticianGiftMemberCountRow,
  PoliticianGiftPartyCountRow,
  PoliticianGiftsPageData,
  PoliticianGiftsQuery,
  PoliticianGiftSummaryRow,
  PoliticianGiftThemeCountRow,
} from "@/lib/politics/gifts-types";

export type {
  GiftHolderKey,
  GiftThemeKey,
  PoliticianGiftEntryRow,
  PoliticianGiftHolderCountRow,
  PoliticianGiftMemberCountRow,
  PoliticianGiftPartyCountRow,
  PoliticianGiftsPageData,
  PoliticianGiftsQuery,
  PoliticianGiftSummaryRow,
  PoliticianGiftThemeCountRow,
};

export type AppointmentKind = "ministry" | "shadow_ministry" | "committee";

export interface PoliticianAppointmentRow {
  appointmentKind: AppointmentKind;
  title: string;
  role: string;
  startDate: string | null;
  endDate: string | null;
  isCurrent: boolean;
  source: string;
  sourceUrl?: string;
}

export interface CommonwealthGrantRow {
  grantAwardId: string;
  agency: string;
  programTitle: string;
  granteeName: string;
  granteeAbn: string | null;
  stockCode: string;
  matchConfidence: "exact_abn" | "verified_manual";
  valueAud: number | null;
  approvalDate: string | null;
  startDate: string | null;
  endDate: string | null;
  stateCode: string | null;
  source: string;
  sourceUrl?: string;
}

const REQUEST_TIMEOUT_MS = 3000;

function asNullableString(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return t ? t : null;
}

function asNullableNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

export async function fetchPoliticianAppointments(
  slug: string,
): Promise<PoliticianAppointmentRow[]> {
  if (skipForBuild()) return [];
  const clean = slug.trim().toLowerCase();
  if (!clean) return [];
  const endpoint = getServerShortsApiUrl();
  if (!endpoint) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  if (typeof timer.unref === "function") timer.unref();
  try {
    const url = buildApiUrl(
      endpoint,
      `/api/v1/politician-appointments?slug=${encodeURIComponent(clean)}`,
    );
    const res = await serverFetchOutsideNextCache(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const body = (await res.json()) as { items?: unknown[] };
    if (!Array.isArray(body?.items)) return [];
    const rows: PoliticianAppointmentRow[] = [];
    for (const raw of body.items) {
      if (typeof raw !== "object" || raw === null) continue;
      const r = raw as Record<string, unknown>;
      const kind = r.appointmentKind;
      const title = typeof r.title === "string" ? r.title.trim() : "";
      if (
        (kind !== "ministry" && kind !== "shadow_ministry" && kind !== "committee") ||
        !title
      ) {
        continue;
      }
      rows.push({
        appointmentKind: kind,
        title,
        role: typeof r.role === "string" ? r.role.trim() : "",
        startDate: asNullableString(r.startDate),
        endDate: asNullableString(r.endDate),
        isCurrent: Boolean(r.isCurrent),
        source: typeof r.source === "string" ? r.source : "aph-parliamentary-handbook",
        sourceUrl: typeof r.sourceUrl === "string" ? r.sourceUrl.trim() : undefined,
      });
    }
    return rows;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchCommonwealthGrantsByStock(
  stockCode: string,
  limit = 5,
): Promise<CommonwealthGrantRow[]> {
  if (skipForBuild()) return [];
  const code = stockCode.trim().toUpperCase();
  if (!code) return [];
  const endpoint = getServerShortsApiUrl();
  if (!endpoint) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  if (typeof timer.unref === "function") timer.unref();
  try {
    const clamped = Math.min(100, Math.max(1, Math.trunc(limit)));
    const url = buildApiUrl(
      endpoint,
      `/api/v1/commonwealth-grants?stock=${encodeURIComponent(code)}&limit=${clamped}`,
    );
    const res = await serverFetchOutsideNextCache(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const body = (await res.json()) as { items?: unknown[] };
    if (!Array.isArray(body?.items)) return [];
    const rows: CommonwealthGrantRow[] = [];
    for (const raw of body.items) {
      if (typeof raw !== "object" || raw === null) continue;
      const r = raw as Record<string, unknown>;
      const grantAwardId = typeof r.grantAwardId === "string" ? r.grantAwardId.trim() : "";
      const agency = typeof r.agency === "string" ? r.agency.trim() : "";
      const granteeName = typeof r.granteeName === "string" ? r.granteeName.trim() : "";
      const matchConfidence = r.matchConfidence;
      if (
        !grantAwardId ||
        !agency ||
        !granteeName ||
        (matchConfidence !== "exact_abn" && matchConfidence !== "verified_manual")
      ) {
        continue;
      }
      rows.push({
        grantAwardId,
        agency,
        programTitle: typeof r.programTitle === "string" ? r.programTitle.trim() : "",
        granteeName,
        granteeAbn: asNullableString(r.granteeAbn),
        stockCode: typeof r.stockCode === "string" ? r.stockCode : code,
        matchConfidence,
        valueAud: asNullableNumber(r.valueAud),
        approvalDate: asNullableString(r.approvalDate),
        startDate: asNullableString(r.startDate),
        endDate: asNullableString(r.endDate),
        stateCode: asNullableString(r.stateCode),
        source: typeof r.source === "string" ? r.source : "grantconnect",
        sourceUrl: typeof r.sourceUrl === "string" ? r.sourceUrl.trim() : undefined,
      });
    }
    return rows;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

const GIFT_HOLDER_LABELS: Record<string, string> = {
  self: "Self",
  spouse_partner: "Spouse/partner",
  dependent_children: "Dependent child",
  unspecified: "Holder not stated",
};

function formatGiftIsoDay(iso: string | null): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function clampGiftsQuery(
  input: Partial<PoliticianGiftsQuery> = {},
): PoliticianGiftsQuery {
  const itemNo: 0 | 11 | 12 =
    input.itemNo === 11 ? 11 : input.itemNo === 12 ? 12 : 0;
  const rawChamber = (input.chamber ?? "").trim().toLowerCase();
  const chamber: "" | "house" | "senate" =
    rawChamber === "house" ? "house" : rawChamber === "senate" ? "senate" : "";
  const partyAb = (input.partyAb ?? "")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 16);
  const rawHolder = (input.holder ?? "").trim().toLowerCase();
  const holder: GiftHolderKey =
    rawHolder === "self" ||
    rawHolder === "spouse_partner" ||
    rawHolder === "dependent_children" ||
    rawHolder === "unspecified"
      ? rawHolder
      : "";
  const rawTheme = (input.theme ?? "").trim().toLowerCase();
  const theme: GiftThemeKey =
    rawTheme === "lounges" ||
    rawTheme === "sport" ||
    rawTheme === "travel" ||
    rawTheme === "arts" ||
    rawTheme === "clubs"
      ? rawTheme
      : "";
  const slug = (input.slug ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "")
    .slice(0, 128);
  const query = (input.query ?? "").trim().slice(0, 100);
  const currentOnly = input.currentOnly !== false;
  const limit = Math.min(200, Math.max(1, Math.trunc(input.limit ?? 50)));
  const offset = Math.max(0, Math.trunc(input.offset ?? 0));

  return {
    itemNo,
    chamber,
    partyAb,
    holder,
    theme,
    slug,
    query,
    currentOnly,
    limit,
    offset,
  };
}

function emptyGiftsResponse(query: PoliticianGiftsQuery, ok: boolean): PoliticianGiftsPageData {
  return {
    query,
    summary: {
      totalEntries: 0,
      giftsCount: 0,
      travelCount: 0,
      distinctMembers: 0,
      datedCount: 0,
      undatedCount: 0,
      asAt: "",
    },
    total: 0,
    entries: [],
    byHolder: [],
    byParty: [],
    topMembers: [],
    topThemes: [],
    ok,
  };
}

function isDefaultGiftsQuery(q: PoliticianGiftsQuery): boolean {
  return (
    q.itemNo === 0 &&
    !q.chamber &&
    !q.partyAb &&
    !q.holder &&
    !q.theme &&
    !q.slug &&
    !q.query &&
    q.currentOnly &&
    q.limit === 50 &&
    q.offset === 0
  );
}

function isPopulatedGiftsData(
  value: PoliticianGiftsPageData | null | undefined,
): value is PoliticianGiftsPageData {
  return Boolean(
    value &&
      value.ok &&
      Array.isArray(value.entries) &&
      value.entries.length > 0 &&
      value.summary &&
      value.summary.totalEntries > 0,
  );
}

async function fetchJsonWithSingleRetry(
  url: string,
  timeoutMs: number,
): Promise<Record<string, unknown> | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    if (typeof timer.unref === "function") timer.unref();
    try {
      const res = await serverFetchOutsideNextCache(url, {
        method: "GET",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      if (res.ok) {
        return (await res.json()) as Record<string, unknown>;
      }
      // Do not retry 4xx client errors; only retry transient 5xx/429 once.
      if (res.status < 500 && res.status !== 429) {
        return null;
      }
    } catch {
      // Transient network error or timeout — fall through to single retry.
    } finally {
      clearTimeout(timer);
    }
    if (attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  return null;
}

export async function fetchPoliticianGifts(
  input: Partial<PoliticianGiftsQuery> = {},
): Promise<PoliticianGiftsPageData> {
  const query = clampGiftsQuery(input);
  if (skipForBuild()) return emptyGiftsResponse(query, false);
  const endpoint = getServerShortsApiUrl();
  if (!endpoint) return emptyGiftsResponse(query, false);

  const useDefaultKv = isDefaultGiftsQuery(query);
  if (useDefaultKv) {
    try {
      const cached = await getCached<PoliticianGiftsPageData>(
        CACHE_KEYS.politicianGiftsDefault(),
      );
      if (isPopulatedGiftsData(cached)) {
        return cached;
      }
    } catch {
      // Never let a KV outage block live reads.
    }
  }

  const params = new URLSearchParams();
  if (query.itemNo === 11 || query.itemNo === 12) {
    params.set("item", String(query.itemNo));
  }
  if (query.chamber) params.set("chamber", query.chamber);
  if (query.partyAb) params.set("party", query.partyAb);
  if (query.holder) params.set("holder", query.holder);
  if (query.theme) params.set("theme", query.theme);
  if (query.slug) params.set("slug", query.slug);
  if (query.query) params.set("q", query.query);
  params.set("current", query.currentOnly ? "true" : "false");
  params.set("limit", String(query.limit));
  if (query.offset > 0) params.set("offset", String(query.offset));

  try {
    const url = buildApiUrl(endpoint, `/api/v1/politician-gifts?${params.toString()}`);
    const body = await fetchJsonWithSingleRetry(url, 5000);
    if (!body) return emptyGiftsResponse(query, false);

    const rawSummary = (body.summary ?? {}) as Record<string, unknown>;
    const summaryAsAt = asNullableString(rawSummary.asAt) ?? "";
    const summary: PoliticianGiftSummaryRow = {
      totalEntries: Number(rawSummary.totalEntries ?? 0),
      giftsCount: Number(rawSummary.giftsCount ?? 0),
      travelCount: Number(rawSummary.travelCount ?? 0),
      distinctMembers: Number(rawSummary.distinctMembers ?? 0),
      datedCount: Number(rawSummary.datedCount ?? 0),
      undatedCount: Number(rawSummary.undatedCount ?? 0),
      asAt: summaryAsAt,
    };

    const entries: PoliticianGiftEntryRow[] = [];
    if (Array.isArray(body.entries)) {
      for (const raw of body.entries) {
        if (typeof raw !== "object" || raw === null) continue;
        const r = raw as Record<string, unknown>;
        const slug = typeof r.slug === "string" ? r.slug.trim() : "";
        const displayName = typeof r.displayName === "string" ? r.displayName.trim() : "";
        const declaredText = typeof r.declaredText === "string" ? r.declaredText.trim() : "";
        if (!slug || !displayName || !declaredText) continue;
        const itemNo: 11 | 12 = Number(r.itemNo) === 12 ? 12 : 11;
        const holder = typeof r.holder === "string" ? r.holder.trim() : "unspecified";
        const declaredFrom = asNullableString(r.declaredFrom) ?? "";
        const declaredTo = asNullableString(r.declaredTo) ?? "";
        entries.push({
          slug,
          displayName,
          partyAb: typeof r.partyAb === "string" ? r.partyAb.trim() : "",
          chamber: typeof r.chamber === "string" ? r.chamber.trim() : "",
          division: typeof r.division === "string" ? r.division.trim() : "",
          memberState: typeof r.memberState === "string" ? r.memberState.trim() : "",
          itemNo,
          itemLabel: itemNo === 12 ? "Sponsored travel" : "Gift",
          holder,
          holderLabel: GIFT_HOLDER_LABELS[holder] ?? "Holder not stated",
          declaredText,
          secondaryText: typeof r.secondaryText === "string" ? r.secondaryText.trim() : "",
          stockCode: typeof r.stockCode === "string" ? r.stockCode.trim() : "",
          companyName: typeof r.companyName === "string" ? r.companyName.trim() : "",
          declaredFrom,
          declaredFromLabel: formatGiftIsoDay(declaredFrom),
          declaredFromKnown: Boolean(r.declaredFromKnown),
          declaredTo,
          declaredToLabel: formatGiftIsoDay(declaredTo),
          currentlyDeclared: Boolean(r.currentlyDeclared),
          sourceUrl: typeof r.sourceUrl === "string" ? r.sourceUrl.trim() : "",
        });
      }
    }

    const byHolder: PoliticianGiftHolderCountRow[] = Array.isArray(body.byHolder)
      ? body.byHolder
          .filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null)
          .map((r) => {
            const holder = typeof r.holder === "string" ? r.holder.trim() : "unspecified";
            return {
              holder,
              holderLabel: GIFT_HOLDER_LABELS[holder] ?? "Holder not stated",
              count: Number(r.count ?? 0),
            };
          })
          .filter((r) => r.count > 0)
      : [];

    const byParty: PoliticianGiftPartyCountRow[] = Array.isArray(body.byParty)
      ? body.byParty
          .filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null)
          .map((r) => ({
            partyAb: typeof r.partyAb === "string" ? r.partyAb.trim() : "",
            entryCount: Number(r.entryCount ?? 0),
            memberCount: Number(r.memberCount ?? 0),
          }))
          .filter((r) => r.entryCount > 0)
      : [];

    const topMembers: PoliticianGiftMemberCountRow[] = Array.isArray(body.topMembers)
      ? body.topMembers
          .filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null)
          .map((r) => ({
            slug: typeof r.slug === "string" ? r.slug.trim() : "",
            displayName: typeof r.displayName === "string" ? r.displayName.trim() : "",
            partyAb: typeof r.partyAb === "string" ? r.partyAb.trim() : "",
            chamber: typeof r.chamber === "string" ? r.chamber.trim() : "",
            division: typeof r.division === "string" ? r.division.trim() : "",
            memberState: typeof r.memberState === "string" ? r.memberState.trim() : "",
            giftsCount: Number(r.giftsCount ?? 0),
            travelCount: Number(r.travelCount ?? 0),
            totalCount: Number(r.totalCount ?? 0),
          }))
          .filter((r) => !!r.slug && r.totalCount > 0)
      : [];

    const validThemes = new Set(["lounges", "sport", "travel", "arts", "clubs"]);
    const topThemes: PoliticianGiftThemeCountRow[] = Array.isArray(body.topThemes)
      ? body.topThemes
          .filter((x): x is Record<string, unknown> => typeof x === "object" && x !== null)
          .filter((r) => typeof r.key === "string" && validThemes.has(r.key))
          .map((r) => ({
            key: r.key as Exclude<GiftThemeKey, "">,
            label: typeof r.label === "string" ? r.label.trim() : String(r.key),
            entryCount: Number(r.entryCount ?? 0),
            memberCount: Number(r.memberCount ?? 0),
          }))
          .filter((r) => r.entryCount > 0)
      : [];

    const result: PoliticianGiftsPageData = {
      query,
      summary,
      total: Number(body.total ?? entries.length),
      entries,
      byHolder,
      byParty,
      topMembers,
      topThemes,
      ok: true,
    };

    if (useDefaultKv && isPopulatedGiftsData(result)) {
      try {
        void setCached(
          CACHE_KEYS.politicianGiftsDefault(),
          result,
          POLITICIANS_TTL,
        );
      } catch {
        // Never let a cache write break a render.
      }
    }

    return result;
  } catch {
    return emptyGiftsResponse(query, false);
  }
}
