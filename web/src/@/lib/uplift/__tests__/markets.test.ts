/** @jest-environment node */
import type { HomeStock } from "../home-shorts";
import { byMonth, dayMoves, dayRows, industryCover, industryTiles } from "../markets";

const stock = (productCode: string, percentageShorted: number, more = {}) => ({
  productCode,
  name: `${productCode} LIMITED`,
  percentageShorted,
  totalProductInIssue: 1_000_000,
  securityType: "ordinary",
  industry: "Materials",
  ...more,
});

describe("dayRows", () => {
  const before = {
    date: "2026-12-10",
    stocks: [
      stock("LOT", 16.5),
      stock("LYC", 17.2),
      stock("PLS", 12, { totalProductInIssue: 700_000 }),
    ],
  };
  const today = {
    date: "2026-12-11",
    stocks: [
      stock("LOT", 17),
      stock("LYC", 16.9),
      stock("PLS", 9),
      stock("IVV", 4, { securityType: "etf", industry: "Not Applic" }),
    ],
  };

  it("gives each security its change since the report before, by code", () => {
    const rows = dayRows(today, before);
    expect(rows.map(({ rank, code, change }) => [rank, code, change])).toEqual([
      [1, "LOT", 0.5],
      [2, "LYC", -0.3],
      [3, "PLS", null],
      [4, "IVV", null],
    ]);
  });

  it("says why a change is missing, and never prints a placeholder industry", () => {
    const [, , placed, fund] = dayRows(today, before);
    expect(placed?.note).toBe("Shares on issue changed");
    expect(fund).toMatchObject({ type: "ETF", note: "Not in the first 100 of the report before" });
    expect(fund?.industry).toBeUndefined();
  });

  it("has no change without a report before", () => {
    expect(dayRows(today).every(({ change }) => change === null)).toBe(true);
  });

  it("orders the moves by size and leaves out the ones it cannot compare", () => {
    const { rose, fell } = dayMoves(dayRows(today, before));
    expect(rose.map(({ code }) => code)).toEqual(["LOT"]);
    expect(fell.map(({ code }) => code)).toEqual(["LYC"]);
  });
});

it("puts days under their month in the order given", () => {
  expect(byMonth(["2026-12-02", "2026-12-01", "2026-11-30"])).toEqual([
    { month: "2026-12", dates: ["2026-12-02", "2026-12-01"] },
    { month: "2026-11", dates: ["2026-11-30"] },
  ]);
});

describe("industries", () => {
  const listed = (code: string, industry: string, pct: number, change: number | null): HomeStock => ({
    rank: 1,
    code,
    name: code,
    industry,
    pct,
    change,
  });

  it("averages the changes that can be compared, and tones by size and direction", () => {
    const tiles = industryTiles([
      listed("A", "Materials", 10, 2),
      listed("B", "Materials", 6, 1.2),
      listed("C", "Materials", 5, null),
      listed("D", "Energy", 4, -0.2),
      listed("E", "Banks", 3, null),
    ]);
    expect(tiles.map(({ name, stocks, tone }) => [name, stocks, tone])).toEqual([
      ["Materials", 3, "l3"],
      ["Energy", 1, "g1"],
      ["Banks", 1, "na"],
    ]);
    expect(tiles[0]?.average).toBe(7);
    expect(tiles[0]?.change).toBeCloseTo(1.6);
  });

  it("says what an average covers", () => {
    expect(industryCover("Banks", 9)).toBe("Every company with a reported short position");
    expect(industryCover("Materials", 50)).toBe("The 50 most shorted in the industry");
    expect(industryCover("Other", 120)).toBe("Stocks the ASX has not classified");
  });
});
