import { getInstitution, listInstitutions } from "~/app/actions/getOwnership";
import { getAvailableDates, getMarketByDate } from "~/app/actions/market/getMarketByDate";
import { sharedRead } from "~/app/actions/shared-read";
import { shortsLatestCacheTags } from "~/app/actions/stockPageCache";
import { shortSector } from "~/@/lib/ownership/kinds";
import { flowCandidates, ownershipFlow, type OwnershipFlowData, type Price } from "~/@/lib/uplift/ownership-flow";

/** The API's most for one call, and more than a report has held. */
const WHOLE_REPORT = 1000;
/** A company missing from the newest report takes its price from one of the two before. */
const REPORTS = 3;
/** Institutions read at once: forty together would be a burst on the API. */
const AT_ONCE = 6;
const REVALIDATE_SECONDS = 21_600;

/**
 * Market cap here is the last close times the shares ASIC counts on issue, which is the count
 * the notices' votes are out of. The screener's figure is a vendor's, and wrong for some
 * companies listed in two places.
 */
async function readPrices(): Promise<{ prices: Map<string, Price>; pricedOn: string }> {
  const { dates } = await getAvailableDates(REPORTS);
  const newest = [...dates].sort().reverse().slice(0, REPORTS);
  const reports = await Promise.all(newest.map((date) => getMarketByDate(date, WHOLE_REPORT, 0)));
  const prices = new Map<string, Price>();
  for (const report of reports) {
    for (const stock of report?.stocks ?? []) {
      const marketCap = Number(stock.marketCap) || 0;
      if (marketCap > 0 && !prices.has(stock.productCode)) {
        prices.set(stock.productCode, { marketCap, shares: Number(stock.totalProductInIssue) || 0 });
      }
    }
  }
  if (prices.size === 0) throw new Error("The ownership flow has no prices");
  return { prices, pricedOn: newest[reports.findIndex((report) => report?.stocks?.length)] ?? "" };
}

async function readFlow(): Promise<OwnershipFlowData> {
  const [directory, { prices, pricedOn }] = await Promise.all([listInstitutions("", "", 200, 0), readPrices()]);
  const asked = flowCandidates(directory?.institutions ?? []);
  const read = [];
  for (let at = 0; at < asked.length; at += AT_ONCE) {
    const answers = await Promise.all(asked.slice(at, at + AT_ONCE).map(({ slug }) => getInstitution(slug)));
    for (const answer of answers) {
      // Without one of them the chart would rank the rest as if it held nothing.
      if (!answer?.institution) throw new Error("The ownership flow could not read an institution");
      const { slug, name, kind } = answer.institution;
      read.push({
        slug,
        name,
        kind,
        positions: answer.positions.map((one) => ({ ...one, votes: one.hasVotes ? Number(one.votes) : 0 })),
      });
    }
  }
  const flow = ownershipFlow(read, prices, pricedOn, shortSector);
  if (!flow) throw new Error("The ownership flow has nothing to draw");
  return flow;
}

/**
 * What ten big institutions have declared, as the flow chart draws it. Held in one shared entry,
 * because it takes some forty reads. A failed read throws, so it is never held.
 */
export function getOwnershipFlow(): Promise<OwnershipFlowData> {
  return sharedRead(["ownership-flow", "v1"], REVALIDATE_SECONDS, readFlow, ["ownership", ...shortsLatestCacheTags()]);
}
