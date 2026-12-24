import { getTopPageData } from "~/app/actions/top/getTopPageData";
import { getBattlegrounds } from "~/app/actions/getBattlegrounds";
import { BattlegroundView } from "~/gen/shorts/v1alpha1/market_pb";
import { toBattlegroundRows } from "~/app/battlegrounds/types";
import { loadNoticeFeed } from "~/app/actions/ownershipExplorer";
import { getDirectorTrades } from "~/app/actions/getDirectorTrades";
import { bailOnEmptyRender } from "~/app/actions/config";
import {
  buildDivergenceSignals,
  type DirectorSummaryInput,
  type DivergenceSummary,
  type ShortSnapshotInput,
} from "~/@/lib/signals/divergence";

function summarizeDirectorTrades(
  code: string,
  trades: Array<{
    tradeType?: string;
    totalValue?: number;
    tradeDate?: string;
  }>,
  cutoffIso: string,
): DirectorSummaryInput {
  let buyCount90d = 0;
  let sellCount90d = 0;
  let netBuyValueAud90d = 0;
  let latestDate: string | null = null;

  for (const t of trades) {
    const date = t.tradeDate ?? "";
    if (!date || date < cutoffIso) continue;
    if (!latestDate || date > latestDate) latestDate = date;
    const kind = (t.tradeType ?? "").toLowerCase();
    const val = typeof t.totalValue === "number" && Number.isFinite(t.totalValue) ? t.totalValue : 0;
    if (kind === "buy") {
      buyCount90d++;
      netBuyValueAud90d += val;
    } else if (kind === "sell") {
      sellCount90d++;
      netBuyValueAud90d -= val;
    }
  }

  return {
    code,
    buyCount90d,
    sellCount90d,
    netBuyValueAud90d,
    latestDate,
  };
}

/** Short interest matched with substantial-holder notices and director trades, for both looks. */
export async function loadDivergence(): Promise<DivergenceSummary> {
  const [topData, battlegroundsResp, noticesPage] = await Promise.all([
    getTopPageData("3m", 100).catch(() => null),
    getBattlegrounds(BattlegroundView.SQUEEZE, 50, 0).catch(() => null),
    loadNoticeFeed({ windowDays: 90, limit: 100 }).catch(() => null),
  ]);

  if (!topData && !battlegroundsResp && (!noticesPage || !noticesPage.ok)) {
    await bailOnEmptyRender();
  }

  // Merge battlegrounds (richer 4w change + daysToCover) with top-100 short list
  const shortSnapshots: ShortSnapshotInput[] = [];
  const seen = new Set<string>();

  if (battlegroundsResp) {
    for (const row of toBattlegroundRows(battlegroundsResp.stocks)) {
      const code = row.stockCode.toUpperCase();
      if (!code || seen.has(code)) continue;
      seen.add(code);
      shortSnapshots.push({
        code,
        name: row.companyName || code,
        shortPct: row.shortPct,
        shortChangePp: Number.isFinite(row.shortPctChange4w)
          ? row.shortPctChange4w
          : null,
        daysToCover: Number.isFinite(row.daysToCover) ? row.daysToCover : null,
      });
    }
  }

  // Build quick change lookup from topData movers
  const moverDeltaByCode = new Map<string, number>();
  for (const m of [
    ...(topData?.movers.biggestGainers ?? []),
    ...(topData?.movers.biggestLosers ?? []),
  ]) {
    moverDeltaByCode.set(m.productCode.toUpperCase(), m.change);
  }

  for (const item of topData?.stockListItems ?? []) {
    const code = item.productCode.toUpperCase();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    shortSnapshots.push({
      code,
      name: item.name || code,
      shortPct: item.shortPercentage,
      shortChangePp: moverDeltaByCode.get(code) ?? null,
      daysToCover: null,
    });
  }

  const notices = noticesPage?.ok ? noticesPage.rows : [];

  const noticesAsOf =
    noticesPage?.asOf && noticesPage.asOf.length > 0 ? noticesPage.asOf : null;

  // First pass to identify the top 10 matched tickers for Appendix 3Y enrichment
  const preliminary = buildDivergenceSignals({
    shorts: shortSnapshots,
    notices,
    shortAsOf: topData?.lastUpdated?.slice(0, 10) ?? null,
    noticesAsOf,
  });

  const cutoffDate = new Date(Date.now() - 90 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const topMatchedCodes = preliminary.rows.slice(0, 10).map((r) => r.code);
  const directorResults = await Promise.all(
    topMatchedCodes.map(async (code) => {
      const resp = await getDirectorTrades(code, 25).catch(() => undefined);
      if (!resp) return null;
      return summarizeDirectorTrades(code, resp.trades, cutoffDate);
    }),
  );
  const directorsByCode = new Map<string, DirectorSummaryInput>();
  for (const d of directorResults) {
    if (d) directorsByCode.set(d.code, d);
  }

  return buildDivergenceSignals({
    shorts: shortSnapshots,
    notices,
    directorsByCode,
    shortAsOf: topData?.lastUpdated?.slice(0, 10) ?? null,
    noticesAsOf,
  });
}
