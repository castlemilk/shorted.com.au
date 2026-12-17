import {
  buildApiUrl,
  getServerShortsApiUrl,
  serverFetchOutsideNextCache,
  skipForBuild,
} from "~/app/actions/config";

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
