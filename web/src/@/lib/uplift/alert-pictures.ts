import { UPLIFT_ASSETS } from "~/@/components/uplift/assets";

/** The landscape that stands for an industry. Health, utilities and transport have none. */
const BY_INDUSTRY: Record<string, string> = {
  Materials: "ponds",
  Energy: "cave",
  "Software & Services": "dishes",
  "Semiconductors & Semiconductor Equipment": "dishes",
  "Telecommunication Services": "dishes",
  "Media & Entertainment": "dishes",
  "Technology Hardware & Equipment": "dishes",
  "Capital Goods": "mill",
  "Commercial & Professional Services": "mill",
  "Automobiles & Components": "mill",
  "Real Estate Management & Development": "suburb",
  "Equity Real Estate Investment Trusts (REITs)": "suburb",
  Banks: "suburb",
  "Food, Beverage & Tobacco": "port",
  "Consumer Discretionary Distribution & Retail": "port",
  "Consumer Staples Distribution & Retail": "port",
  "Consumer Durables & Apparel": "port",
  "Household & Personal Products": "port",
  "Consumer Services": "coast",
  Insurance: "coast",
  "Financial Services": "coast",
};

/** What lies under a company's line on the alerts page, or null for none. */
export function alertPicture(industry: string | undefined): string | null {
  const name = industry && BY_INDUSTRY[industry];
  return name ? `${UPLIFT_ASSETS}/atlas/${name}.webp` : null;
}
