import { siteConfig } from "~/@/config/site";
import { getTopPageData } from "~/app/actions/top/getTopPageData";
import { getBattlegrounds } from "~/app/actions/getBattlegrounds";
import { BattlegroundView } from "~/gen/shorts/v1alpha1/market_pb";
import { toBattlegroundRows } from "~/app/battlegrounds/types";
import { getMarketMovesFeed } from "~/app/actions/market-moves/getMarketMoves";
import { buildPulseRssXml } from "~/@/lib/pulse/rss";

export const revalidate = 1800;

export async function GET() {
  const [topData, battlegroundsResp, marketMoves] = await Promise.all([
    getTopPageData("3m", 100).catch(() => null),
    getBattlegrounds(BattlegroundView.SQUEEZE, 8, 0).catch(() => null),
    getMarketMovesFeed().catch(() => []),
  ]);

  const battlegrounds = (
    battlegroundsResp ? toBattlegroundRows(battlegroundsResp.stocks) : []
  ).map((row) => ({
    code: row.stockCode,
    name: row.companyName || row.stockCode,
    shortPct: row.shortPct,
    shortPctChange4w: row.shortPctChange4w,
    daysToCover: row.daysToCover,
  }));

  const xml = buildPulseRssXml({
    siteUrl: siteConfig.url,
    lastUpdated: topData?.lastUpdated ?? null,
    gainers: topData?.movers.biggestGainers ?? [],
    losers: topData?.movers.biggestLosers ?? [],
    battlegrounds,
    marketMoves: (marketMoves ?? []).flatMap((mv) => {
      if (!mv.stockCode) return [];
      return [
        {
          stockCode: mv.stockCode,
          companyName: mv.companyName ?? mv.stockCode,
          headline: mv.headline,
          summary: mv.summary,
          moveDate: mv.observedAt,
          priceChangePct: mv.changePct ?? undefined,
        },
      ];
    }),
  });

  return new Response(xml, {
    headers: {
      "Content-Type": "application/rss+xml; charset=utf-8",
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
    },
  });
}
