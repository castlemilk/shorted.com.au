import { getTopShortsDataClient } from "~/app/actions/client/getTopShorts";
import { toHomeRow, type HomePeriod, type HomeRow } from "~/@/lib/uplift/home-shorts";

/** Ranked rows from the API, by the same call the current home page makes from the browser. */
export async function loadRows(
  period: HomePeriod,
  count: number,
  offset: number,
  fresh = false,
  leaveOut?: readonly string[],
): Promise<HomeRow[]> {
  return (await loadSeries(period, count, offset, fresh)).map((raw, index) =>
    toHomeRow(raw, offset + index + 1, "", leaveOut),
  );
}

/** The same answer as it comes, for a list that keeps something else of each stock. */
export async function loadSeries(period: HomePeriod, count: number, offset: number, fresh = false) {
  return (await getTopShortsDataClient(period, count, offset, fresh)).timeSeries;
}
