import { getTopShortsDataClient } from "~/app/actions/client/getTopShorts";
import type { HomePeriod } from "~/@/lib/uplift/home-shorts";
import { addPositions } from "~/@/lib/uplift/positions";
import type { TopStock } from "~/@/lib/uplift/top-stocks";

/** The next page from the API, by the call the current `/shorts` makes from the browser. */
export async function loadPositions(
  period: HomePeriod,
  before: readonly TopStock[],
  asked: { offset: number; limit: number },
) {
  return addPositions(before, await getTopShortsDataClient(period, asked.limit, asked.offset), asked);
}
