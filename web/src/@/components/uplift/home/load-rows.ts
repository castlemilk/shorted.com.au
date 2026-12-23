import { getTopShortsDataClient } from "~/app/actions/client/getTopShorts";
import { toHomeRow, type HomePeriod, type HomeRow } from "~/@/lib/uplift/home-shorts";

/** Ranked rows from the API, by the same call the current home page makes from the browser. */
export async function loadRows(
  period: HomePeriod,
  count: number,
  offset: number,
  fresh = false,
): Promise<HomeRow[]> {
  const { timeSeries } = await getTopShortsDataClient(period, count, offset, fresh);
  return timeSeries.map((raw, index) => toHomeRow(raw, offset + index + 1));
}
