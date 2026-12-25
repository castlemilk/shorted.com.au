import { cache } from "react";
import { loadFundPortfolio } from "~/app/actions/ownershipFunds";

/**
 * The fund's portfolio, read once per render. A fund the record does not hold is
 * `missing` (the page's 404); an outage is an empty page, never a 404, so a transient
 * failure is not cached as a missing fund. React's cache shares the read between
 * generateMetadata and the page.
 */
export const readFund = cache((fundKey: string) => loadFundPortfolio({ fundKey }));
