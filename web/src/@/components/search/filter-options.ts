/**
 * The industry groups as the ASX writes them. The search compares them letter by
 * letter: "Mining" or "Healthcare" is no group, and found nothing.
 */
export const INDUSTRIES = [
  "Automobiles & Components",
  "Banks",
  "Capital Goods",
  "Commercial & Professional Services",
  "Consumer Discretionary Distribution & Retail",
  "Consumer Durables & Apparel",
  "Consumer Services",
  "Consumer Staples Distribution & Retail",
  "Energy",
  "Equity Real Estate Investment Trusts (REITs)",
  "Financial Services",
  "Food, Beverage & Tobacco",
  "Health Care Equipment & Services",
  "Household & Personal Products",
  "Insurance",
  "Materials",
  "Media & Entertainment",
  "Pharmaceuticals, Biotechnology & Life Sciences",
  "Real Estate Management & Development",
  "Semiconductors & Semiconductor Equipment",
  "Software & Services",
  "Technology Hardware & Equipment",
  "Telecommunication Services",
  "Transportation",
  "Utilities",
];

export const MARKET_CAP_RANGES = [
  { label: "Large Cap", sublabel: ">$10B", value: "large" },
  { label: "Mid Cap", sublabel: "$2B-$10B", value: "mid" },
  { label: "Small Cap", sublabel: "<$2B", value: "small" },
];
