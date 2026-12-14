/**
 * Pure Short-Interest vs. Substantial-Holder & Director Divergence Engine.
 *
 * Cross-references official ASIC daily short positions with ASX substantial
 * holder notices (603/604/605) and Appendix 3Y director dealings to surface
 * mechanical divergences without inventing opaque composite scores.
 */

export type DivergenceSignalKind =
  | "bullish_divergence"
  | "squeeze_fuel"
  | "bearish_alignment";

export interface ShortSnapshotInput {
  code: string;
  name: string;
  shortPct: number;
  /** Change in percentage points over recent window (3m or 4w), null if unavailable. */
  shortChangePp: number | null;
  daysToCover: number | null;
}

export interface SubstantialNoticeInput {
  code: string;
  companyName: string;
  holder: string;
  holderHref: string | null;
  holderKind: string;
  /** API notice event: became | increased | decreased | changed | ceased | nz */
  event: string;
  votingPower: string;
  change: string;
  changePp: number | null;
  released: string;
  url: string;
}

export interface DirectorSummaryInput {
  code: string;
  buyCount90d: number;
  sellCount90d: number;
  netBuyValueAud90d: number;
  latestDate: string | null;
}

export interface DivergenceRow {
  code: string;
  name: string;
  signal: DivergenceSignalKind;
  signalLabel: string;
  shortPct: number;
  shortChangePp: number | null;
  daysToCover: number | null;
  /** Number of substantial-holder notices matched in the window. */
  noticeCount: number;
  /** Net substantial-holder direction across matched notices. */
  institutionalDirection: "accumulating" | "reducing" | "mixed";
  /** Latest substantial-holder notice for this stock. */
  latestNotice: {
    holder: string;
    holderHref: string | null;
    event: string;
    votingPower: string;
    change: string;
    changePp: number | null;
    released: string;
    url: string;
  };
  /** Optional Appendix 3Y director activity in the trailing 90 days. */
  directorActivity: {
    buyCount90d: number;
    sellCount90d: number;
    netBuyValueAud90d: number;
    latestDate: string | null;
  } | null;
  /** Plain-English one-line factual reading of the divergence. */
  summary: string;
}

export interface DivergenceSummary {
  rows: DivergenceRow[];
  counts: {
    total: number;
    bullishDivergence: number;
    squeezeFuel: number;
    bearishAlignment: number;
  };
  shortAsOf: string | null;
  noticesAsOf: string | null;
}

const SIGNAL_LABELS: Record<DivergenceSignalKind, string> = {
  bullish_divergence: "Institutions buying vs. shorts",
  squeeze_fuel: "Shorts covering + buying",
  bearish_alignment: "Shorts + holders exiting",
};

/** Classify one substantial holder notice as +1 (adding), -1 (reducing), or 0 (neutral/unclear). */
export function noticeDirectionScore(notice: Pick<SubstantialNoticeInput, "event" | "changePp">): -1 | 0 | 1 {
  const ev = notice.event.toLowerCase();
  if (ev === "became" || ev === "increased") return 1;
  if (ev === "ceased" || ev === "decreased") return -1;
  if (notice.changePp !== null && Number.isFinite(notice.changePp)) {
    if (notice.changePp > 0.05) return 1;
    if (notice.changePp < -0.05) return -1;
  }
  return 0;
}

function formatPp(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "n/a";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)} pp`;
}

/**
 * Joins ASIC short-interest snapshots with ASX substantial-holder notices (and
 * optional Appendix 3Y director trade summaries) into a ranked divergence ledger.
 *
 * Rules:
 * - Only stocks with shortPct >= minShortPct (default 2.0%) are included so
 *   trivial <2% short noise does not masquerade as a crowded-short divergence.
 * - Institutional direction is summed across all notices for the stock in the window.
 * - Classification:
 *     - accumulating + falling shorts (shortChangePp <= -0.5) => squeeze_fuel
 *     - accumulating + elevated/rising shorts                 => bullish_divergence
 *     - reducing     + elevated/rising shorts                 => bearish_alignment
 * - Sorted by signal conviction: squeeze_fuel & bullish_divergence prioritized
 *   alongside higher shortPct and absolute change magnitude.
 */
export function buildDivergenceSignals(params: {
  shorts: readonly ShortSnapshotInput[];
  notices: readonly SubstantialNoticeInput[];
  directorsByCode?: ReadonlyMap<string, DirectorSummaryInput>;
  minShortPct?: number;
  shortAsOf?: string | null;
  noticesAsOf?: string | null;
}): DivergenceSummary {
  const minShortPct = params.minShortPct ?? 2.0;

  const shortByCode = new Map<string, ShortSnapshotInput>();
  for (const s of params.shorts) {
    const code = s.code.trim().toUpperCase();
    if (!code || !Number.isFinite(s.shortPct) || s.shortPct < minShortPct) continue;
    const prev = shortByCode.get(code);
    // Keep the entry with richer fields (prefer non-null daysToCover / shortChangePp)
    if (!prev || (prev.daysToCover === null && s.daysToCover !== null)) {
      shortByCode.set(code, { ...s, code });
    }
  }

  const noticesByCode = new Map<string, SubstantialNoticeInput[]>();
  for (const n of params.notices) {
    const code = n.code.trim().toUpperCase();
    if (!code || !shortByCode.has(code)) continue;
    const list = noticesByCode.get(code) ?? [];
    list.push({ ...n, code });
    noticesByCode.set(code, list);
  }

  const rows: DivergenceRow[] = [];

  for (const [code, stockNotices] of noticesByCode.entries()) {
    const shortInfo = shortByCode.get(code);
    if (!shortInfo) continue;

    // Sort newest notice first
    const sortedNotices = [...stockNotices].sort((a, b) =>
      b.released.localeCompare(a.released),
    );
    const latest = sortedNotices[0]!;

    let netScore = 0;
    let addCount = 0;
    let reduceCount = 0;
    for (const n of sortedNotices) {
      const dir = noticeDirectionScore(n);
      netScore += dir;
      if (dir > 0) addCount++;
      else if (dir < 0) reduceCount++;
    }

    const director = params.directorsByCode?.get(code) ?? null;
    if (netScore === 0 && director) {
      if (director.buyCount90d > director.sellCount90d) netScore = 1;
      else if (director.sellCount90d > director.buyCount90d) netScore = -1;
    }

    if (netScore === 0) continue;

    const institutionalDirection: DivergenceRow["institutionalDirection"] =
      addCount > 0 && reduceCount > 0
        ? "mixed"
        : netScore > 0
          ? "accumulating"
          : "reducing";

    const shortFalling =
      shortInfo.shortChangePp !== null && shortInfo.shortChangePp <= -0.5;

    let signal: DivergenceSignalKind;
    if (netScore > 0 && shortFalling) {
      signal = "squeeze_fuel";
    } else if (netScore > 0) {
      signal = "bullish_divergence";
    } else {
      signal = "bearish_alignment";
    }

    const changePhrase =
      shortInfo.shortChangePp !== null
        ? ` (${formatPp(shortInfo.shortChangePp)})`
        : "";
    const noticePhrase = `${latest.holder} ${latest.event === "became" ? "became substantial" : latest.event} at ${latest.votingPower}`;
    const dirPhrase =
      director && director.buyCount90d > 0
        ? `; ${director.buyCount90d} director buy${director.buyCount90d > 1 ? "s" : ""} in 90d`
        : "";

    rows.push({
      code,
      name: shortInfo.name || latest.companyName || code,
      signal,
      signalLabel: SIGNAL_LABELS[signal],
      shortPct: shortInfo.shortPct,
      shortChangePp: shortInfo.shortChangePp,
      daysToCover: shortInfo.daysToCover,
      noticeCount: sortedNotices.length,
      institutionalDirection,
      latestNotice: {
        holder: latest.holder,
        holderHref: latest.holderHref,
        event: latest.event,
        votingPower: latest.votingPower,
        change: latest.change,
        changePp: latest.changePp,
        released: latest.released,
        url: latest.url,
      },
      directorActivity: director
        ? {
            buyCount90d: director.buyCount90d,
            sellCount90d: director.sellCount90d,
            netBuyValueAud90d: director.netBuyValueAud90d,
            latestDate: director.latestDate,
          }
        : null,
      summary: `${shortInfo.shortPct.toFixed(2)}% short${changePhrase} while ${noticePhrase}${dirPhrase}.`,
    });
  }

  // Deterministic ranking: higher short %, boosted by director confirmation and recency
  rows.sort((a, b) => {
    const scoreOf = (r: DivergenceRow) =>
      r.shortPct +
      (r.directorActivity && r.directorActivity.buyCount90d > 0 ? 2.5 : 0) +
      (r.signal === "squeeze_fuel" ? 1.5 : 0) +
      Math.min(2, r.noticeCount * 0.4);
    const diff = scoreOf(b) - scoreOf(a);
    if (Math.abs(diff) > 1e-6) return diff;
    return a.code.localeCompare(b.code);
  });

  let bullishDivergence = 0;
  let squeezeFuel = 0;
  let bearishAlignment = 0;
  for (const r of rows) {
    if (r.signal === "bullish_divergence") bullishDivergence++;
    else if (r.signal === "squeeze_fuel") squeezeFuel++;
    else bearishAlignment++;
  }

  return {
    rows,
    counts: {
      total: rows.length,
      bullishDivergence,
      squeezeFuel,
      bearishAlignment,
    },
    shortAsOf: params.shortAsOf ?? null,
    noticesAsOf: params.noticesAsOf ?? null,
  };
}

/** Escape a single CSV cell safely (mitigating formula injection). */
function csvCell(value: string | number | null | undefined): string {
  const raw = value === null || value === undefined ? "" : String(value);
  const safe = /^[=+\-@]/.test(raw) ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function divergenceRowsToCsv(rows: readonly DivergenceRow[]): string {
  const header = [
    "Code",
    "Company",
    "Signal",
    "Short %",
    "Short Change (pp)",
    "Days to Cover",
    "Latest Substantial Holder",
    "Notice Event",
    "Voting Power",
    "Notice Change (pp)",
    "Notice Date",
    "Director Buys (90d)",
    "Director Sells (90d)",
  ];
  const lines = [header.map(csvCell).join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.code,
        r.name,
        r.signalLabel,
        r.shortPct.toFixed(2),
        r.shortChangePp !== null ? r.shortChangePp.toFixed(2) : "",
        r.daysToCover !== null ? r.daysToCover.toFixed(1) : "",
        r.latestNotice.holder,
        r.latestNotice.event,
        r.latestNotice.votingPower,
        r.latestNotice.changePp !== null ? r.latestNotice.changePp.toFixed(2) : "",
        r.latestNotice.released,
        r.directorActivity ? r.directorActivity.buyCount90d : "",
        r.directorActivity ? r.directorActivity.sellCount90d : "",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  return lines.join("\n") + "\n";
}
