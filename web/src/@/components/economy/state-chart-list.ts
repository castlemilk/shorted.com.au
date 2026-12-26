import type { EconomyIconName } from "./economy-icon";
import { hasDiesel, hasLabour } from "./availability";
import {
  STATE_NAMES,
  type EconomySeriesDisplayFormat,
  type StateSlug,
} from "@/lib/economy/map-metrics";

export interface StateChart {
  title: string;
  icon: EconomyIconName;
  /** One series, or two in the same unit on one scale. */
  series: { key: string; label: string }[];
  ariaLabel: string;
  format: EconomySeriesDisplayFormat;
}

/** Every chart on a state's economy page, for the current page and the uplift's. */
export function stateChartList(state: StateSlug): {
  economy: StateChart[];
  finances: StateChart[];
  breakdown: StateChart[];
} {
  const name = STATE_NAMES[state];
  const chart = (
    title: string,
    icon: EconomyIconName,
    key: string,
    ariaLabel: string,
    format: EconomySeriesDisplayFormat,
  ): StateChart => ({
    title,
    icon,
    series: [{ key, label: title }],
    ariaLabel: `${name} ${ariaLabel}`,
    format,
  });
  const finance = (
    title: string,
    key: string,
    ariaLabel: string,
    format: EconomySeriesDisplayFormat = "aud",
  ) => chart(title, "state-finances", `govfin.${key}.${state}`, `government ${ariaLabel}`, format);

  return {
    economy: [
      ...(hasLabour(state)
        ? [
            chart(
              "Unemployment rate",
              "unemployment",
              `labour.unemployment_rate.total.${state}.seasadj`,
              "unemployment rate",
              "percent",
            ),
          ]
        : []),
      chart(
        "State final demand",
        "sfd",
        `gdp.state_final_demand_chain_volume.total.${state}.seasadj`,
        "state final demand",
        "aud",
      ),
      chart(
        "Goods exports",
        "exports",
        `trade.export_value.total.${state}`,
        "goods exports",
        "aud",
      ),
      chart(
        "Goods imports",
        "imports",
        `trade.import_value.total.${state}`,
        "goods imports",
        "aud",
      ),
      ...(hasDiesel(state)
        ? [
            chart(
              "Diesel sales",
              "diesel",
              `petroleum.sales.diesel_oil_total.${state}`,
              "diesel sales",
              "megalitres",
            ),
          ]
        : []),
      chart(
        "Retail turnover",
        "trade-balance",
        `retail.turnover.total.${state}.seasadj`,
        "retail turnover",
        "aud",
      ),
      chart(
        "Dwelling approvals",
        "company-footprint",
        `approvals.dwelling_units.total.${state}`,
        "dwelling approvals",
        "number",
      ),
      chart(
        "Estimated resident population",
        "participation",
        `population.erp.total.${state}`,
        "estimated resident population",
        "number",
      ),
      chart(
        "Household spending",
        "sfd",
        `spending.household.total.${state}.seasadj`,
        "household spending",
        "aud",
      ),
      {
        title: "New housing lending commitments",
        icon: "cash-rate",
        series: [
          {
            key: `lending.new_commitments.owner_occupier.${state}.seasadj`,
            label: "Owner-occupier",
          },
          { key: `lending.new_commitments.investor.${state}.seasadj`, label: "Investor" },
        ],
        ariaLabel: `${name} new housing lending commitments`,
        format: "aud",
      },
      chart(
        "Construction work done",
        "company-footprint",
        `construction.work_done.total.${state}.seasadj`,
        "construction work done",
        "aud",
      ),
    ],
    finances: [
      finance("Total revenue", "revenue.total", "total revenue"),
      finance("Total expenses", "expenses.total", "total expenses"),
      finance(
        "Net operating balance",
        "net_operating_balance.total",
        "net operating balance",
        "aud_signed",
      ),
    ],
    breakdown: [
      finance("Taxation revenue", "revenue.taxation", "taxation revenue"),
      finance("Current grants", "revenue.grants", "grants revenue"),
      finance("Employee expenses", "expenses.employees", "employee expenses"),
      finance("Interest expenses", "expenses.interest", "interest expenses"),
    ],
  };
}
