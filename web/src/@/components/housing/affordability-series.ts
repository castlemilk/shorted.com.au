import type { HousingIconName } from "./housing-icon";

/** The national affordability measures, for both looks of the panel. */

export const RATE_SERIES = [
  { measure: "cash_rate", label: "Cash rate" },
  { measure: "mortgage_rate_oo", label: "Owner-occupier mortgage rate" },
  { measure: "mortgage_rate_investor", label: "Investor mortgage rate" },
] as const;

export const CREDIT_SERIES = [
  { measure: "housing_credit_growth_oo", label: "Owner-occupier credit" },
  { measure: "housing_credit_growth_investor", label: "Investor credit" },
] as const;

export const RENT_WAGE_SERIES = [
  { measure: "rents_index", label: "Rents" },
  { measure: "wage_index", label: "Wages" },
] as const;

export const BALANCE_SHEET_SERIES = [
  { measure: "household_dwelling_assets", label: "Dwelling assets" },
  { measure: "household_net_worth", label: "Net worth" },
  { measure: "household_liabilities", label: "Liabilities" },
] as const;

export const MEASURE_TILES = [
  {
    icon: "mortgage",
    label: "Rates",
    detail: "Monthly · % p.a.",
    description: "Cash and outstanding owner-occupier and investor mortgage rates.",
  },
  {
    icon: "debt",
    label: "Credit growth",
    detail: "Monthly · annual % change",
    description: "Total housing credit and its owner-occupier and investor split.",
  },
  {
    icon: "income",
    label: "Affordability",
    detail: "Quarterly · index, YoY & share",
    description: "Rents, wages, price-to-income and investor lending share.",
  },
  {
    icon: "median-price",
    label: "Balance sheet",
    detail: "Quarterly · AUD",
    description: "Household dwelling assets, net worth and liabilities.",
  },
] as const satisfies ReadonlyArray<{
  icon: HousingIconName;
  label: string;
  detail: string;
  description: string;
}>;
