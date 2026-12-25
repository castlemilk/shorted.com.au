import { upliftDivergingRamp, upliftRamp } from "~/@/lib/housing/map-ramp";
import { indexTrend, type DropIndexPointView } from "~/@/lib/housing/drop-index-reading";
import { stateChartList } from "~/@/components/economy/state-chart-list";
import { plainTitle, rankingTitle, statePrices } from "../places";
import { allDates, inSpan, nearestDate, spansFor, timeSpan } from "../time-lines";

const utc = (year: number, month = 0) => Date.UTC(year, month, 1);
const line = (name: string, ...years: number[]) => ({
  name,
  points: years.map((year) => ({ t: utc(year), value: year })),
});

describe("time lines", () => {
  it("offers a shorter span only when it would hide something", () => {
    expect(spansFor([])).toEqual([]);
    expect(spansFor([line("a", 2021, 2026)])).toEqual([]);
    expect(spansFor([line("a", 2018, 2026)])).toEqual(["5y", "max"]);
    expect(spansFor([line("a", 2002, 2026)])).toEqual(["5y", "10y", "max"]);
  });

  it("measures a span back from the newest figure of any line", () => {
    const lines = [line("a", 2002, 2015, 2021, 2026), line("b", 2010, 2020)];
    expect(timeSpan(lines)).toEqual([utc(2002), utc(2026)]);
    expect(inSpan(lines, "5y").map(({ points }) => points.map(({ value }) => value))).toEqual([
      [2021, 2026],
      [],
    ]);
    expect(inSpan(lines, "max")).toEqual(lines);
  });

  it("reads lines of different frequencies on their joined dates", () => {
    const dates = allDates([line("a", 2020, 2022), line("b", 2021, 2022)]);
    expect(dates).toEqual([utc(2020), utc(2021), utc(2022)]);
    expect(nearestDate(dates, utc(2021, 2))).toBe(1);
    expect(nearestDate(dates, utc(2030))).toBe(2);
  });
});

describe("statePrices", () => {
  const metric = (regionCode: string, measure: string, value: number) => ({
    regionCode,
    regionType: "state",
    measure,
    value,
    qoqPct: 1,
    yoyPct: 2,
  });

  it("lists the states with a mean price, dearest first, and leaves out the rest", () => {
    const rows = statePrices([
      metric("VIC", "mean_price", 900_000),
      metric("NSW", "mean_price", 1_200_000),
      metric("NSW", "investor_loan_share", 33),
      metric("WA", "mean_price", 0),
      metric("AUS", "mean_price", 1_000_000),
    ]);
    expect(rows.map(({ stateCode }) => stateCode)).toEqual(["NSW", "VIC"]);
    expect(rows[0]!.investorShare).toBe(33);
    expect(rows[1]!.investorShare).toBeUndefined();
  });
});

describe("titles", () => {
  it("drops the capitals and the dash of the current pages", () => {
    expect(rankingTitle("Most Expensive Suburbs in New South Wales")).toBe(
      "Most expensive suburbs in New South Wales",
    );
    expect(plainTitle("Refinery output — diesel")).toBe("Refinery output: diesel");
  });
});

describe("map ramps", () => {
  it("run between the theme's tokens and stay inside them", () => {
    expect(upliftRamp(0)).toContain("var(--tm-flat)");
    expect(upliftRamp(1)).toContain("var(--tm-loss-3) 100%");
    expect(upliftRamp(9)).toBe(upliftRamp(1));
    expect(upliftRamp(Number.NaN)).toBe(upliftRamp(0));
    expect(upliftDivergingRamp(0.5)).toContain(" 0%");
    expect(upliftDivergingRamp(0)).toContain("var(--chart-2) 100%");
  });
});

describe("stateChartList", () => {
  const titles = (state: "vic" | "act") => stateChartList(state).economy.map(({ title }) => title);

  it("leaves out the series a state does not publish", () => {
    expect(titles("vic")).toEqual(expect.arrayContaining(["Unemployment rate", "Diesel sales"]));
    expect(titles("act")).not.toContain("Unemployment rate");
    expect(titles("act")).not.toContain("Diesel sales");
  });
});

describe("indexTrend", () => {
  const points = (count: number, last: number): DropIndexPointView[] =>
    Array.from({ length: count }, (_, day) => ({
      snapshotDate: `2026-08-${String(day + 13).padStart(2, "0")}`,
      dropRate: day === count - 1 ? last : 0.04,
      medianDropPct: 0.05,
      panelSuburbs: 100,
      coverageRatio: 1,
      isGap: false,
      activeAddresses: 1,
      droppedAddresses: 1,
      withdrawnThenRelisted: 0,
      delistedCount: 0,
    }));
  const trend = (rows: DropIndexPointView[]) => indexTrend(rows, rows.at(-1)!, "2026-08-13");

  it("claims no direction before there are 14 readings", () => {
    expect(trend(points(13, 0.09)).label).toMatch(/^Not enough history yet/);
    expect(trend(points(14, 0.09)).direction).toBe("rising");
    expect(trend(points(14, 0.042)).direction).toBe("flat");
  });
});
