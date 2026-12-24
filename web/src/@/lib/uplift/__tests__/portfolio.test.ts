/** @jest-environment node */
import { summarizePortfolioShortExposure } from "~/app/portfolio/components/portfolio-short-brief";
import { shortExposure, signedMoney } from "../portfolio";

const holding = (symbol: string, marketValue: number | null, shortPct: number | null) => ({
  symbol,
  shares: 1,
  marketValue,
  shortPct,
  change30dPp: null,
  asOfDate: null,
});

describe("shortExposure", () => {
  const holdings = [
    holding("RIO", 6000, 9),
    holding("NXT", 3000, 15),
    holding("WTC", 1000, 12),
    holding("ABC", null, 20),
    holding("XYZ", 5000, null),
  ];

  it("splits the weighted short interest between the holdings, largest first", () => {
    const { parts } = shortExposure(holdings);
    expect(parts.map(({ code }) => code)).toEqual(["RIO", "NXT", "WTC"]);
    expect(parts.reduce((sum, { points }) => sum + points, 0)).toBeCloseTo(
      summarizePortfolioShortExposure(holdings).weightedShortPct!,
    );
  });

  it("gives the share of the counted value in stocks above 10% short", () => {
    expect(shortExposure(holdings).aboveTenPct).toBeCloseTo(40);
  });

  it("gives nothing when no holding has both a price and a reading", () => {
    expect(shortExposure(holdings.slice(3))).toEqual({ parts: [], aboveTenPct: null });
  });
});

describe("signedMoney", () => {
  it("signs a gain and a loss, and not a change that rounds to nothing", () => {
    expect(signedMoney(6104.2)).toBe("+$6,104");
    expect(signedMoney(-745)).toBe("−$745");
    expect(signedMoney(-0.2)).toBe("$0");
  });
});
