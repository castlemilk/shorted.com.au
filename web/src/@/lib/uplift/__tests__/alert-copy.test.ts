import { GROSS_SHORT_FEED_LIVE } from "@/lib/gross-short-feed";
import { QUICK_ALERT_PRESETS, parseInitialCondition } from "~/app/alerts/alert-builder-model";
import { conditionUsesThreshold, type AlertEventCompanyView } from "~/app/alerts/alert-model";
import {
  INDUSTRY_CHOICES,
  STOCK_CHOICES,
  USUAL_THRESHOLD,
  alertDetail,
  alertName,
  alertsAre,
  sentLines,
} from "../alert-copy";

const company: AlertEventCompanyView = {
  productCode: "BMN",
  companyName: "BANNERMAN ENERGY",
  latestPercent: 13.03,
  previousPercent: 9.9,
  changePoints: 3.13,
  rank: 7,
  previousRank: 0,
  filingSummary: null,
};
const event = { target: "Energy", reportDate: "2026-12-18", threshold: 10 };

describe("what an alert says", () => {
  it("names the rule with its number", () => {
    expect(alertName({ condition: "short-interest-above", threshold: 17.5 })).toBe("Goes above 17.5%");
    expect(alertName({ condition: "short-interest-rises", threshold: 1 })).toBe("Jumps 1 point in one report");
    expect(alertName({ scope: "industry", condition: "short-interest-rises", threshold: 1.5 })).toBe(
      "Any company jumps 1.5 points in one report",
    );
    expect(alertDetail({ condition: "cash-runway-below", threshold: 2 })).toBe("Enough for two quarters or less");
    expect(alertDetail({ condition: "cash-runway-below", threshold: 1 })).toBe("Enough for one quarter or less");
  });

  it("has a usual number for each rule that takes one, and no other", () => {
    for (const condition of [...STOCK_CHOICES, ...INDUSTRY_CHOICES]) {
      expect(USUAL_THRESHOLD[condition] !== null).toBe(conditionUsesThreshold(condition));
    }
  });

  it("says what an email was about", () => {
    expect(sentLines({ ...event, condition: "short-interest-above" }, company, "Bannerman")).toEqual({
      what: "Bannerman went above 10%",
      figure: "To 13.03%, 18 Dec",
    });
    expect(sentLines({ ...event, condition: "new-top-ten-entry" }, company, "Bannerman")).toEqual({
      what: "Bannerman entered the ten most shorted in Energy",
      figure: "Number 7, 18 Dec",
    });
    expect(
      sentLines({ ...event, condition: "director-trade" }, { ...company, filingSummary: "Bought 20,000 shares" }, "Bannerman")
        .figure,
    ).toBe("Bought 20,000 shares, 18 Dec");
  });

  it("counts a few alerts in words", () => {
    expect([1, 2, 12].map(alertsAre)).toEqual(["One alert is", "Two alerts are", "12 alerts are"]);
  });

  it("offers no alert on short sales that we do not receive", () => {
    expect(GROSS_SHORT_FEED_LIVE).toBe(false);
    expect([...STOCK_CHOICES, ...INDUSTRY_CHOICES]).not.toContain("gross-short-spike");
    expect(QUICK_ALERT_PRESETS.map(({ condition }) => condition)).not.toContain("gross-short-spike");
    expect(parseInitialCondition("gross-short-spike", "stock")).toBe("short-interest-rises");
  });
});
