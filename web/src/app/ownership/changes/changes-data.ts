import {
  defaultCompareFund,
  defaultPair,
  orderFundsForCompare,
  type FundComparison,
} from "~/@/components/ownership/funds/fund-model";
import { bailOnEmptyRender } from "~/app/actions/config";
import { listInstitutions } from "~/app/actions/getOwnership";
import { loadNoticeFeed } from "~/app/actions/ownershipExplorer";
import { compareFundSnapshots, loadFundPortfolio, loadFunds } from "~/app/actions/ownershipFunds";

/** What /ownership/changes reads, for both looks of the page. A server module. */

/**
 * The notice feed's own parameters. Its filter chips rebuild the query from these alone,
 * so a chip's link names no tab; a URL that names one of them opens the notices tab.
 */
export const NOTICE_FEED_PARAMS = ["window", "since", "until", "event", "kind", "stock", "industry", "holder", "cursor"];

const EMPTY_COMPARISON: FundComparison = { ok: false, from: "", to: "", sourceFrom: "", sourceTo: "", rows: [] };

export async function changesPage() {
  const [funds, feed, directory] = await Promise.all([
    loadFunds(),
    loadNoticeFeed({}),
    listInstitutions("", "", 200, 0),
  ]);

  // The Fund select lists the funds with two file dates first (a fund with one is still listed,
  // after them). The default is the first index fund with two files, read with its two newest
  // file dates; an empty registry leaves the table with no fund.
  const options = orderFundsForCompare(funds.funds).map((fund) => ({
    key: fund.key,
    ticker: fund.ticker,
    name: fund.name,
    snapshotCount: fund.snapshotCount ?? 0,
  }));
  const defaultFund = defaultCompareFund(funds.funds);
  let defaultDates: string[] = [];
  let comparison: FundComparison = EMPTY_COMPARISON;
  let datesFailed = false;
  if (defaultFund) {
    const portfolio = await loadFundPortfolio({ fundKey: defaultFund.key });
    defaultDates = portfolio.fund?.snapshotDates ?? [];
    datesFailed = !portfolio.ok;
  }
  const pair = defaultPair(defaultDates);
  if (defaultFund && pair.from !== "" && pair.to !== "") {
    comparison = await compareFundSnapshots({ fundKey: defaultFund.key, from: pair.from, to: pair.to });
  }
  const defaults = { fund: defaultFund?.key ?? "", from: pair.from, to: pair.to };

  // A read that did not answer is a shell: the page bails so the cache is shortened. The
  // default comparison is part of that: its error copy must not be baked in for an hour.
  const comparisonFailed = defaultFund !== undefined && pair.from !== "" && pair.to !== "" && !comparison.ok;
  const failed = !funds.ok || !feed.ok || !feed.activityOk || directory === undefined || datesFailed || comparisonFailed;
  // An honest empty feed is the page's content (spec 14.8): only a read that failed is a shell.
  if (failed) await bailOnEmptyRender();

  // The registry the notice feed's holder select reads: the whole directory only (see notices/page.tsx).
  const holders =
    directory !== undefined && directory.total <= directory.institutions.length
      ? directory.institutions.map((inst) => ({ slug: inst.slug, name: inst.name }))
      : [];

  return { options, defaults, defaultDates, comparison, feed, holders, failed };
}
