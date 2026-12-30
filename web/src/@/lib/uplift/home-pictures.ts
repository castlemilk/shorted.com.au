import { UPLIFT_ASSETS } from "~/@/components/uplift/assets";

/** The home page's landscapes, in the order they stand in the strip under the list's lines. */
export const HOME_PICTURES = ["ponds", "cave", "dishes", "mill", "suburb", "port", "coast"] as const;
export type HomePicture = (typeof HOME_PICTURES)[number];

export const HOME_ART = `${UPLIFT_ASSETS}/home`;

const BY_INDUSTRY: Record<string, HomePicture> = {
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

/** The picture that stands for an industry, or null: health, utilities and transport have none. */
export function pictureFor(industry: string | undefined): HomePicture | null {
  return (industry ? BY_INDUSTRY[industry] : null) ?? null;
}
