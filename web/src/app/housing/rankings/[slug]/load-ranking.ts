import { formatHousingMoney } from "~/@/components/housing/housing-ranking-table";
import { HOUSING_RANKINGS, type RankingDefinition } from "~/@/lib/housing-rankings/registry";
import { rankSuburbs, type RankedSuburb } from "~/@/lib/housing-rankings/rank";
import { STATE_NAMES, stateSlug } from "~/@/lib/housing/states";
import { bailOnEmptyRender } from "~/app/actions/config";
import { getHousingRankingData } from "~/app/actions/getHousingRankingData";

const MAX_RENDERED_ROWS = 100;

function formatAsOf(iso: string): string {
  if (!iso) return "";
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-AU", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function leaderValue(row: RankedSuburb, ranking: RankingDefinition): string {
  if (ranking.metric === "growth-asc" || ranking.metric === "growth-desc") {
    return `${row.yoyPct > 0 ? "+" : ""}${row.yoyPct.toFixed(1)}%`;
  }
  if (ranking.metric === "affordability") {
    return `${row.affordabilityRatio!.toFixed(1)}× income`;
  }
  return formatHousingMoney(row.latestMedianPrice);
}

/** One ranking's rows and what is said about them, for both looks of the page. */
export async function loadRanking(ranking: RankingDefinition) {
  const data = await getHousingRankingData(ranking.stateCode);
  const rankedRows = data ? rankSuburbs(data.suburbs, ranking.metric) : [];
  if (rankedRows.length === 0) await bailOnEmptyRender();

  const visibleRows = rankedRows.slice(0, MAX_RENDERED_ROWS);
  const stateName = STATE_NAMES[ranking.stateCode]!;
  const statePath = `/housing/${stateSlug(ranking.stateCode)}`;
  const asOf = formatAsOf(data?.asOfDate ?? "");
  const sameMetricOtherStates = Object.values(HOUSING_RANKINGS).filter(
    (candidate) =>
      candidate.metric === ranking.metric &&
      candidate.stateCode !== ranking.stateCode,
  );

  return { data, rankedRows, visibleRows, stateName, statePath, asOf, sameMetricOtherStates };
}
