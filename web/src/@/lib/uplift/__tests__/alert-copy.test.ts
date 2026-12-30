import { GROSS_SHORT_FEED_LIVE } from "@/lib/gross-short-feed";
import { QUICK_ALERT_PRESETS, parseInitialCondition } from "~/app/alerts/alert-builder-model";
import { conditionUsesThreshold, type AlertCondition } from "~/app/alerts/alert-model";
import { CONDITION_OPTIONS, LEVELS, alertName, alertSentence } from "../alert-copy";

describe("what an alert says", () => {
  it("names the rule with its level", () => {
    expect(alertName({ condition: "short-interest-above", threshold: 15 })).toBe("Short interest above 15%");
    expect(alertName({ condition: "short-interest-rises", threshold: 1 })).toBe("Short interest up 1 point or more");
    expect(alertName({ condition: "cash-runway-below", threshold: 2 })).toBe("Cash runway of 2 quarters or less");
    expect(alertName({ condition: "director-trade", threshold: null })).toBe("Director trade");
  });

  it("says who, what and how often", () => {
    expect(
      alertSentence({ scope: "stock", target: "BHP", condition: "short-interest-above", threshold: "5", cadence: "Daily" }),
    ).toBe("Tell me when BHP goes above 5% short. Checked after each new ASIC report.");
    expect(
      alertSentence({ scope: "industry", target: "Materials", condition: "short-interest-rises", threshold: "1.5", cadence: "Weekly" }),
    ).toBe("Tell me when short interest in any company in Materials rises by 1.5 points or more in a week. Checked once a week.");
    expect(
      alertSentence({ scope: "stock", target: "", condition: "director-trade", threshold: "5", cadence: "Daily" }),
    ).toContain("your stock");
  });

  it("offers a level for each rule that takes one, and no other", () => {
    for (const { value } of CONDITION_OPTIONS) {
      expect(LEVELS[value as AlertCondition] !== undefined).toBe(conditionUsesThreshold(value));
    }
    expect(CONDITION_OPTIONS).toHaveLength(7);
  });

  it("offers no alert on short sales that we do not receive", () => {
    expect(GROSS_SHORT_FEED_LIVE).toBe(false);
    expect(CONDITION_OPTIONS.map(({ value }) => value)).not.toContain("gross-short-spike");
    expect(QUICK_ALERT_PRESETS.map(({ condition }) => condition)).not.toContain("gross-short-spike");
    expect(parseInitialCondition("gross-short-spike", "stock")).toBe("short-interest-rises");
  });
});
