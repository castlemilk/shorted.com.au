import { GROSS_SHORT_FEED_LIVE } from "@/lib/gross-short-feed";
import type { AlertCadence, AlertCondition, AlertScope } from "~/app/alerts/alert-model";

/** The alerts page's words for the rules in `app/alerts/alert-model.ts`. */

interface AlertRule {
  condition: AlertCondition;
  threshold: number | string | null;
}

const quarters = (level: number | string) => `${level} ${Number(level) === 1 ? "quarter" : "quarters"}`;
const points = (level: number | string) => `${level} ${Number(level) === 1 ? "point" : "points"}`;

/** What an alert waits for, as its name: "Short interest above 15%". */
export function alertName({ condition, threshold }: AlertRule): string {
  const level = threshold ?? "–";
  switch (condition) {
    case "short-interest-above":
      return `Short interest above ${level}%`;
    case "short-interest-rises":
      return `Short interest up ${points(level)} or more`;
    case "new-top-ten-entry":
      return "New to the top ten";
    case "director-trade":
      return "Director trade";
    case "substantial-holder":
      return "Substantial holder notice";
    case "capital-raising":
      return "Capital raising";
    case "gross-short-spike":
      return `Daily gross short sales of ${level}% or more`;
    case "cash-runway-below":
      return `Cash runway of ${quarters(level)} or less`;
  }
}

/** The whole alert as one sentence, for the builder. */
export function alertSentence({
  scope,
  target,
  condition,
  threshold,
  cadence,
}: AlertRule & { scope: AlertScope; target: string; cadence: AlertCadence }): string {
  const level = threshold ?? "–";
  const who =
    scope === "industry" ? `any company in ${target || "your industry"}` : target || "your stock";
  const event = ((): string => {
    switch (condition) {
      case "short-interest-above":
        return `${who} goes above ${level}% short`;
      case "short-interest-rises":
        return `short interest in ${who} rises by ${points(level)} or more ${cadence === "Weekly" ? "in a week" : "from one report to the next"}`;
      case "new-top-ten-entry":
        return `a company enters the ten most shorted in ${target || "your industry"}`;
      case "director-trade":
        return `${who} lodges a director trade`;
      case "substantial-holder":
        return `a substantial holder notice is lodged for ${who}`;
      case "capital-raising":
        return `${who} announces a capital raising`;
      case "gross-short-spike":
        return `a day’s gross short sales in ${who} reach ${level}% of its shares`;
      case "cash-runway-below":
        return `${who} reports ${quarters(level)} of cash or less`;
    }
  })();
  return `Tell me when ${event}. ${cadence === "Weekly" ? "Checked once a week." : "Checked after each new ASIC report."}`;
}

/** The choices under "Tell me when", in the order of the current page. */
const OPTIONS: readonly { value: AlertCondition; label: string; industryOnly?: boolean }[] = [
  { value: "short-interest-above", label: "Short interest goes above" },
  { value: "short-interest-rises", label: "Short interest rises by" },
  { value: "director-trade", label: "A director trades (Appendix 3Y)" },
  { value: "substantial-holder", label: "A substantial holder lodges a notice (603, 604, 605)" },
  { value: "capital-raising", label: "A capital raising is announced (placement, SPP, 3B)" },
  { value: "gross-short-spike", label: "Daily gross short sales reach (T+1)" },
  { value: "cash-runway-below", label: "Cash runway falls to" },
  { value: "new-top-ten-entry", label: "A company enters the top ten", industryOnly: true },
];
export const CONDITION_OPTIONS = OPTIONS.filter(
  ({ value }) => value !== "gross-short-spike" || GROSS_SHORT_FEED_LIVE,
);

/** How far the level's slider goes. The box beside it takes any number. */
export const LEVELS: Partial<Record<AlertCondition, { max: number; step: number }>> = {
  "short-interest-above": { max: 25, step: 0.5 },
  "short-interest-rises": { max: 10, step: 0.1 },
  "gross-short-spike": { max: 5, step: 0.1 },
  "cash-runway-below": { max: 12, step: 1 },
};
