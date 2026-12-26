import { getBattlegrounds } from "~/app/actions/getBattlegrounds";
import { getIndustryData } from "~/app/actions/industry/getIndustryData";
import { getTopPageData } from "~/app/actions/top/getTopPageData";
import { toBattlegroundRows } from "~/app/battlegrounds/types";
import { BattlegroundView } from "~/gen/shorts/v1alpha1/market_pb";
import { buildPulseDigest } from "~/@/lib/pulse/digest";
import { fetchCapitalRaisingsFeed, fetchSqueezeRadarFeed } from "~/server/radars";

/** The digest's figures. A read that fails leaves its own part empty. */
export async function loadDigest() {
  const [topData, battlegroundsResp, industries, squeezeFeed, raisingsFeed] = await Promise.all([
    getTopPageData("3m", 100).catch(() => null),
    getBattlegrounds(BattlegroundView.SQUEEZE, 10, 0).catch(() => null),
    getIndustryData().catch(() => []),
    fetchSqueezeRadarFeed({ minShortPct: 2, limit: 5 }).catch(() => null),
    fetchCapitalRaisingsFeed({ days: 14, limit: 5 }).catch(() => null),
  ]);
  const squeezeTop = squeezeFeed?.ok ? squeezeFeed.items.slice(0, 5) : [];
  const raisingsTop = raisingsFeed?.ok ? raisingsFeed.items.slice(0, 5) : [];

  const battlegrounds = (
    battlegroundsResp ? toBattlegroundRows(battlegroundsResp.stocks) : []
  ).map((row) => ({
    code: row.stockCode,
    name: row.companyName || row.stockCode,
    shortPct: row.shortPct,
    shortPctChange4w: row.shortPctChange4w,
    daysToCover: row.daysToCover,
    squeezeScore: row.squeezeScore,
  }));

  const digest = buildPulseDigest({
    asOfIso: topData?.lastUpdated ?? null,
    gainers: topData?.movers.biggestGainers ?? [],
    losers: topData?.movers.biggestLosers ?? [],
    battlegrounds,
    sectors: industries.map((i) => ({
      name: i.name,
      avgShortPercent: i.avgShortPercent,
      stockCount: i.stockCount,
    })),
  });

  return { digest, squeezeTop, raisingsTop, lastUpdated: topData?.lastUpdated };
}
