import type { TopPageData } from "~/app/actions/top/getTopPageData";
import type { IndustryStats } from "~/app/actions/industry/getIndustryData";
import type { MarketMoveView } from "~/@/lib/market-moves/view";
import {
  findCorporateActionForCode,
  isDeferredSettlementCode,
} from "~/@/lib/shorts/corporate-actions";
import type { PulseCommunityCandidate } from "./pulse-community-strip";

export interface PulseBattlegroundItem {
  code: string;
  name: string;
  shortPct: number;
  shortPctChange4w: number;
  daysToCover: number;
}

export interface PulseInput {
  topData: TopPageData | null;
  battlegrounds: PulseBattlegroundItem[];
  industries: IndustryStats[];
  marketMoves: MarketMoveView[];
}

function formatAsOf(iso?: string): string | null {
  if (!iso) return null;
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString("en-AU", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Australia/Sydney",
  });
}

/** The lists both looks of `/pulse` draw. A mover with no like for like change is left out. */
export function pulseView({ topData, battlegrounds, industries, marketMoves }: PulseInput) {
  const asOf = formatAsOf(topData?.lastUpdated);
  const asOfIso = topData?.lastUpdated?.slice(0, 10) ?? null;
  const isComparableMover = (code: string) =>
    !isDeferredSettlementCode(code) &&
    findCorporateActionForCode(code, asOfIso) === null;
  const gainers = (topData?.movers.biggestGainers ?? []).filter((m) =>
    isComparableMover(m.productCode),
  );
  const losers = (topData?.movers.biggestLosers ?? []).filter((m) =>
    isComparableMover(m.productCode),
  );
  const volatile = (topData?.movers.mostVolatile ?? []).filter((m) =>
    isComparableMover(m.productCode),
  );
  const communityCandidates: PulseCommunityCandidate[] = [];
  const seenCommunity = new Set<string>();
  for (const row of battlegrounds) {
    if (!seenCommunity.has(row.code)) {
      seenCommunity.add(row.code);
      communityCandidates.push({
        code: row.code,
        name: row.name,
        shortPct: row.shortPct,
      });
    }
  }
  for (const m of [...gainers, ...losers]) {
    if (!seenCommunity.has(m.productCode)) {
      seenCommunity.add(m.productCode);
      communityCandidates.push({
        code: m.productCode,
        name: m.name,
        shortPct: m.latestShortPosition,
      });
    }
  }
  const topIndustries = [...industries]
    .filter((i) => i.stockCount > 0 && i.avgShortPercent > 0)
    .sort((a, b) => b.avgShortPercent - a.avgShortPercent)
    .slice(0, 6);
  const notableMoves = marketMoves.slice(0, 5);

  const hasAnyLiveData =
    gainers.length > 0 ||
    losers.length > 0 ||
    battlegrounds.length > 0 ||
    topIndustries.length > 0 ||
    notableMoves.length > 0;

  return {
    asOf,
    gainers,
    losers,
    volatile,
    communityCandidates,
    topIndustries,
    notableMoves,
    hasAnyLiveData,
  };
}
