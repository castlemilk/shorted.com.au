import type { PortfolioHolding } from "~/app/actions/portfolio";

/** Six letters or digits at most: shares have three or four, options and notes up to six. */
const CODE = /^[A-Z0-9]{3,6}$/;

/** Why this holding cannot be added, in words for its owner, or null when it can. */
export function holdingProblem({ symbol, shares, averagePrice }: PortfolioHolding): string | null {
  if (!CODE.test(symbol)) return "Pick a stock from the list, or type its ASX code, such as BHP.";
  if (!(Number.isFinite(shares) && shares > 0)) return "The number of shares has to be more than 0.";
  if (!(Number.isFinite(averagePrice) && averagePrice >= 0)) return "The price cannot be below $0.";
  return null;
}

/** What was typed into the form, as a holding. Part of a share is kept: some brokers sell them. */
export const typedHolding = (typed: {
  symbol: string;
  shares: string;
  averagePrice: string;
}): PortfolioHolding => ({
  symbol: typed.symbol.trim().toUpperCase(),
  shares: Number(typed.shares),
  averagePrice: Number(typed.averagePrice),
});
