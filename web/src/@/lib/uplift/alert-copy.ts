import type {
  AlertCondition,
  AlertEventCompanyView,
  AlertEventView,
  AlertScope,
} from "~/app/alerts/alert-model";
import { fixed, shortDate } from "~/@/components/uplift/format";

/** The alerts page's words for the rules in `app/alerts/alert-model.ts`. */

interface AlertRule {
  scope?: AlertScope;
  condition: AlertCondition;
  threshold: number | null;
}

const count = (level: number | null, unit: string) =>
  `${level ?? "–"} ${unit}${level === 1 ? "" : "s"}`;
/** Cash is counted in quarters, and small numbers are words. */
const quarters = (level: number | null) =>
  level === 1 ? "one quarter" : level === 2 ? "two quarters" : count(level, "quarter");

/** What an alert waits for, as its name: "Goes above 15%". */
export function alertName({ scope = "stock", condition, threshold }: AlertRule): string {
  const any = scope === "industry";
  switch (condition) {
    case "short-interest-above":
      return any ? `Any company goes above ${threshold ?? "–"}%` : `Goes above ${threshold ?? "–"}%`;
    case "short-interest-rises":
      return `${any ? "Any company jumps" : "Jumps"} ${count(threshold, "point")} in one report`;
    case "new-top-ten-entry":
      return "A company enters its ten most shorted";
    case "director-trade":
      return "A director buys or sells";
    case "substantial-holder":
      return "A large holder buys or sells";
    case "capital-raising":
      return any ? "A company raises money" : "Raises money";
    case "gross-short-spike":
      return `${any ? "Any company has" : "Has"} ${threshold ?? "–"}% sold short in a day`;
    case "cash-runway-below":
      return any ? "A company is running low on cash" : "Cash is running low";
  }
}

/** Under the name, where the name leaves something out. */
export function alertDetail({ scope = "stock", condition, threshold }: AlertRule): string {
  const any = scope === "industry";
  switch (condition) {
    case "new-top-ten-entry":
      return "Ranked by how much is sold short";
    case "director-trade":
      return any ? "In any of its companies" : "Shares in their own company";
    case "substantial-holder":
      return "Anyone with 5% or more";
    case "capital-raising":
      return "By selling new shares";
    case "cash-runway-below":
      return `Enough for ${quarters(threshold)} or less`;
    default:
      return "";
  }
}

/** What can be switched on beside a stock's level, and for an industry. In the order shown. */
export const STOCK_CHOICES: readonly AlertCondition[] = [
  "short-interest-rises",
  "director-trade",
  "substantial-holder",
  "capital-raising",
  "cash-runway-below",
];
export const INDUSTRY_CHOICES: readonly AlertCondition[] = [
  "new-top-ten-entry",
  "short-interest-rises",
  "short-interest-above",
  "director-trade",
  "substantial-holder",
  "capital-raising",
  "cash-runway-below",
];

/** The number a rule takes when nobody has asked for another. Null for a rule without one. */
export const USUAL_THRESHOLD: Record<AlertCondition, number | null> = {
  "short-interest-above": 10,
  "short-interest-rises": 1.5,
  "new-top-ten-entry": null,
  "director-trade": null,
  "substantial-holder": null,
  "capital-raising": null,
  "gross-short-spike": 1,
  "cash-runway-below": 2,
};

/** One company in an email that went out: what happened, and the figure and day behind it. */
export function sentLines(
  event: Pick<AlertEventView, "condition" | "threshold" | "target" | "reportDate">,
  company: AlertEventCompanyView,
  name: string,
): { what: string; figure: string } {
  const day = shortDate(event.reportDate);
  const to = `To ${fixed(company.latestPercent, 2)}%, ${day}`;
  const filed = company.filingSummary ? `${company.filingSummary}, ${day}` : day;
  switch (event.condition) {
    case "short-interest-above":
      return { what: `${name} went above ${event.threshold ?? "–"}%`, figure: to };
    case "short-interest-rises":
      return { what: `${name} jumped ${fixed(company.changePoints, 2)} points`, figure: to };
    case "new-top-ten-entry":
      return {
        what: `${name} entered the ten most shorted in ${event.target}`,
        figure: company.rank > 0 ? `Number ${company.rank}, ${day}` : to,
      };
    case "director-trade":
      return { what: `A director of ${name} bought or sold`, figure: filed };
    case "substantial-holder":
      return { what: `A large holder of ${name} bought or sold`, figure: filed };
    case "capital-raising":
      return { what: `${name} is raising money`, figure: filed };
    case "gross-short-spike":
      return { what: `${name} had ${event.threshold ?? "–"}% sold short in a day`, figure: day };
    case "cash-runway-below":
      return { what: `${name} is running low on cash`, figure: filed };
  }
}

const WORDS = "No One Two Three Four Five Six Seven Eight Nine".split(" ");
/** `Two alerts are`, `One alert is`: the start of a sentence about a few of them. */
export const alertsAre = (n: number) => `${WORDS[n] ?? n} ${n === 1 ? "alert is" : "alerts are"}`;
export const alertsOf = (n: number) => `${n} ${n === 1 ? "alert" : "alerts"}`;
