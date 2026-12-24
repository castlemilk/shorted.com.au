import { getTopPageData } from "~/app/actions/top/getTopPageData";
import { getBattlegrounds } from "~/app/actions/getBattlegrounds";
import { BattlegroundView } from "~/gen/shorts/v1alpha1/market_pb";
import { toBattlegroundRows } from "~/app/battlegrounds/types";
import { getIndustryData } from "~/app/actions/industry/getIndustryData";
import { getMarketMovesFeed } from "~/app/actions/market-moves/getMarketMoves";
import { bailOnEmptyRender } from "~/app/actions/config";
import type { PulseBattlegroundItem, PulseInput } from "./pulse-view";

/** What `/pulse` is drawn from. Each read may fail alone; all of them failing caps the render. */
export async function loadPulse(): Promise<PulseInput> {
  const [topData, battlegroundsResp, industries, marketMoves] =
    await Promise.all([
      getTopPageData("3m", 100).catch(() => null),
      getBattlegrounds(BattlegroundView.SQUEEZE, 8, 0).catch(() => null),
      getIndustryData().catch(() => []),
      getMarketMovesFeed().catch(() => []),
    ]);

  const battlegrounds: PulseBattlegroundItem[] = (
    battlegroundsResp ? toBattlegroundRows(battlegroundsResp.stocks) : []
  ).map((row) => ({
    code: row.stockCode,
    name: row.companyName || row.stockCode,
    shortPct: row.shortPct,
    shortPctChange4w: row.shortPctChange4w,
    daysToCover: row.daysToCover,
  }));

  if (!topData && battlegrounds.length === 0 && industries.length === 0) {
    await bailOnEmptyRender();
  }

  return { topData, battlegrounds, industries, marketMoves: marketMoves ?? [] };
}
