import {
  conditionUsesThreshold,
  type AlertCadence,
  type AlertCondition,
  type AlertScope,
} from "~/app/alerts/alert-model";
import {
  industryLabelFromSlug,
  parseInitialCadence,
  parseInitialCondition,
} from "~/app/alerts/alert-builder-model";
import { createSlug } from "~/@/lib/industry-slug";

/** What an address asks the alerts page to start with. */
export interface AlertStart {
  scope: AlertScope;
  /** A stock's code or an industry's name. Empty when the address names only what to wait for. */
  target: string;
  /** What is switched on. Null leaves it to the page. */
  on: AlertCondition[] | null;
  /** The numbers asked for: a percentage, a rise in points, quarters of cash. */
  numbers: Partial<Record<AlertCondition, number>>;
  cadence: AlertCadence;
}

const numberIn = (text: string | null | undefined) => {
  const value = Number(text);
  return value > 0 && value <= 100 ? Math.round(value * 10) / 10 : undefined;
};

/**
 * `/alerts?stock=LYC&condition=…&threshold=18`, which the whole site links to, and `with`, which
 * only `alertAddress` writes. Null when it asks for nothing.
 */
export function readAlertStart(search: string, industryNames: readonly string[]): AlertStart | null {
  const params = new URLSearchParams(search);
  const code = (params.get("stock") ?? params.get("code") ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
  const industry = params.get("industry");
  const asked = (params.get("with") ?? params.get("condition") ?? "").split(",").filter(Boolean);
  if (!code && !industry && asked.length === 0) return null;
  const scope: AlertScope = industry && !code ? "industry" : "stock";

  const on: AlertCondition[] = [];
  const numbers: AlertStart["numbers"] = {};
  const keep = (condition: AlertCondition, number: string | null | undefined) => {
    const value = numberIn(number);
    if (value !== undefined && conditionUsesThreshold(condition)) numbers[condition] = value;
  };
  for (const item of asked) {
    const [name, number] = item.split(":");
    const condition = parseInitialCondition(name, scope);
    // A company is not its own top ten.
    if (on.includes(condition) || (scope === "stock" && condition === "new-top-ten-entry")) continue;
    on.push(condition);
    keep(condition, number);
  }
  keep(on[0] ?? "short-interest-above", params.get("threshold") ?? params.get("shortPct"));
  return {
    scope,
    target:
      scope === "stock"
        ? code
        : (industryNames.find((name) => createSlug(name) === createSlug(industry!)) ??
          industryLabelFromSlug(industry!)),
    on: on.length > 0 ? on : null,
    numbers,
    cadence: parseInitialCadence(params.get("cadence") ?? undefined),
  };
}

/** The address of the choices on the page, for coming back to them after signing in or paying. */
export function alertAddress({ scope, target, on, numbers, cadence }: AlertStart): string {
  const parts = [
    scope === "stock" ? `stock=${encodeURIComponent(target)}` : `industry=${createSlug(target)}`,
  ];
  if (on?.length) {
    parts.push(
      `with=${on
        .map((condition) =>
          numbers[condition] === undefined ? condition : `${condition}:${numbers[condition]}`,
        )
        .join(",")}`,
    );
  }
  if (cadence === "Weekly") parts.push("cadence=weekly");
  return `/alerts?${parts.join("&")}`;
}
