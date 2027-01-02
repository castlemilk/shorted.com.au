/**
 * The groups that the home page's explorer sorts companies into. Three commodities stand alone,
 * because short sellers treat them so and the ASX files them all under materials or energy. The
 * rest gather the ASX's own industries under plain names.
 */
export const SECTORS = [
  { id: "uranium", name: "Uranium", word: "uranium" },
  { id: "lithium", name: "Lithium", word: "lithium" },
  { id: "rare-earths", name: "Rare earths", word: "rare earths" },
  { id: "materials", name: "Materials", word: "other materials" },
  { id: "energy", name: "Energy", word: "energy" },
  { id: "technology", name: "Technology", word: "technology" },
  { id: "health", name: "Health", word: "health care" },
  { id: "industrials", name: "Industrials", word: "industrials" },
  { id: "consumer", name: "Consumer", word: "consumer goods" },
  { id: "leisure", name: "Leisure", word: "travel and leisure" },
  { id: "property", name: "Property", word: "property" },
  { id: "finance", name: "Finance", word: "banks and finance" },
  { id: "other", name: "Other", word: "other industries" },
] as const;
export type SectorId = (typeof SECTORS)[number]["id"];

const BY_ID = new Map(SECTORS.map((sector) => [sector.id, sector]));
export const sectorNamed = (id: SectorId) => BY_ID.get(id)!;

/** Those that are a theme with a page of its own, and the theme's slug. */
export const THEMED = ["uranium", "lithium", "rare-earths"] as const;

const BY_INDUSTRY: Record<string, SectorId> = {
  Materials: "materials",
  Energy: "energy",
  Utilities: "energy",
  "Software & Services": "technology",
  "Media & Entertainment": "technology",
  "Telecommunication Services": "technology",
  "Technology Hardware & Equipment": "technology",
  "Semiconductors & Semiconductor Equipment": "technology",
  "Health Care Equipment & Services": "health",
  "Pharmaceuticals, Biotechnology & Life Sciences": "health",
  "Capital Goods": "industrials",
  "Commercial & Professional Services": "industrials",
  Transportation: "industrials",
  "Automobiles & Components": "consumer",
  "Consumer Discretionary Distribution & Retail": "consumer",
  "Consumer Durables & Apparel": "consumer",
  "Consumer Staples Distribution & Retail": "consumer",
  "Food, Beverage & Tobacco": "consumer",
  "Household & Personal Products": "consumer",
  "Consumer Services": "leisure",
  "Equity Real Estate Investment Trusts (REITs)": "property",
  "Real Estate Management & Development": "property",
  Banks: "finance",
  "Financial Services": "finance",
  Insurance: "finance",
  // Some companies are filed under the sector above the industry.
  "Information Technology": "technology",
  "Communication Services": "technology",
  "Health Care": "health",
  Industrials: "industrials",
  "Consumer Discretionary": "consumer",
  "Consumer Staples": "consumer",
  "Real Estate": "property",
  Financials: "finance",
};

/** An ASX industry's group. One that the ASX has not classified, or has renamed, is in Other. */
export const sectorOfIndustry = (industry: string | undefined): SectorId => BY_INDUSTRY[industry ?? ""] ?? "other";
