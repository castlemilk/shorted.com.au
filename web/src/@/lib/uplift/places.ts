/** Figures the redrawn housing pages take from responses the current ones already read. */
import { ALL_STATES } from "~/@/lib/housing/states";

interface RegionMetric {
  regionCode: string;
  regionType: string;
  measure: string;
  value: number;
  qoqPct: number;
  yoyPct: number;
}

export interface StatePrice {
  stateCode: string;
  meanPrice: number;
  qoqPct: number;
  yoyPct: number;
  /** Investors' share of new housing loans, per cent. */
  investorShare?: number;
}

/** The mean price of all homes in each state that has one, dearest first. */
export function statePrices(metrics: readonly RegionMetric[]): StatePrice[] {
  const of = (stateCode: string, measure: string) =>
    metrics.find((metric) => metric.regionCode === stateCode && metric.measure === measure);
  return ALL_STATES.flatMap((stateCode) => {
    const price = of(stateCode, "mean_price");
    if (!price || !(price.value > 0)) return [];
    return [
      {
        stateCode,
        meanPrice: price.value,
        qoqPct: price.qoqPct,
        yoyPct: price.yoyPct,
        investorShare: of(stateCode, "investor_loan_share")?.value,
      },
    ];
  }).sort((a, b) => b.meanPrice - a.meanPrice);
}

/** Titles from the current pages, without the dash the new look does not use. */
export const plainTitle = (text: string) => text.replace(/ — /g, ": ");

/** "Most Expensive Suburbs in New South Wales" with only its first word and the state capitalised. */
export function rankingTitle(h1: string): string {
  const [what = "", ...where] = h1.split(" in ");
  return [what.charAt(0) + what.slice(1).toLowerCase(), ...where].join(" in ");
}
