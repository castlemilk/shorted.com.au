/** @jest-environment node */
import { homeShorts } from "../home-data";

const mockSeries = jest.fn();
const mockReport = jest.fn();
jest.mock("~/app/actions/getTopShorts", () => ({
  getTopShortsData: (...args: unknown[]) => mockSeries(...args) as unknown,
  getTopShortsSummary: () => Promise.resolve({ timeSeries: [] }),
}));
jest.mock("~/app/actions/market/getMarketByDate", () => ({
  getMarketByDate: (...args: unknown[]) => mockReport(...args) as unknown,
}));
jest.mock("~/app/actions/homeRankings", () => ({
  homeRankings: (series: { productCode: string }[] | undefined) =>
    Promise.resolve(
      series ? { positionDate: "2026-12-18T00:00:00Z", lastGood: false, rows: series.slice(0, 10) } : null,
    ),
}));

const DAY = 86_400_000;
/** Trading days back from the last report. */
const days = Array.from({ length: 60 }, (_, i) => new Date(Date.parse("2026-12-18") - i * DAY))
  .filter((date) => date.getUTCDay() % 6)
  .map((date) => date.toISOString().slice(0, 10));
const codes = Array.from({ length: 30 }, (_, i) => `C${String(i + 1).padStart(2, "0")}`);
const HOLE = "2026-12-14";
/** A second day like it, for one test. */
let hole = "";
/** C25 jumps on the last day, and on one day most filings are missing. */
const pctOn = (i: number, day: string) => {
  const usual = 20 - i * 0.5 + (i % 2 ? 0.01 : -0.01) * days.indexOf(day);
  if ([HOLE, hole].includes(day) && i !== 4) return usual / 2;
  return i === 24 && day === "2026-12-18" ? usual + 5 : usual;
};
const byRank = (day: string) =>
  codes
    .map((code, i) => ({ code, i, pct: pctOn(i, day) }))
    .sort((a, b) => b.pct - a.pct);

beforeEach(() => {
  mockReport.mockReset();
  mockSeries.mockImplementation(async () => ({
    timeSeries: byRank("2026-12-18").map(({ code, i, pct }) => ({
      productCode: code,
      name: `${code} LIMITED`,
      latestShortPosition: pct,
      points: days
        .map((day) => ({ timestamp: `${day}T00:00:00Z`, shortPosition: pctOn(i, day) }))
        .reverse(),
    })),
  }));
  mockReport.mockImplementation((date: string) => {
    const stocks = byRank(date).map(({ code, i, pct }) => ({
      productCode: code,
      name: `${code} LIMITED`,
      percentageShorted: pct,
      totalProductInIssue: 1000,
      marketCap: date === "2026-12-18" ? 5500 : 5000,
      daysToCover: i === 0 ? 0 : 12.34,
      industry: "Energy",
      securityType: "ordinary",
    }));
    const fund = { ...stocks[0]!, productCode: "GEAR", name: "Geared Fund", percentageShorted: 50, securityType: "etf" };
    return Promise.resolve({ date, stocks: [fund, ...stocks], totalCount: 781, previousDate: days[days.indexOf(date) + 1] });
  });
});

test("reads the day from the newest report, with funds out of the places", async () => {
  const { day, lead, reported, rows, stocks, asOf, incomplete } = await homeShorts();
  // No industry of made-up companies is crowded, so the week's moves take the tiles.
  expect(day).toMatchObject({
    headline: "Short sellers are spread across the market.",
    slots: [{ kind: "move", move: { row: { code: "C25" } } }, { kind: "move" }],
  });
  expect(lead).toMatchObject({ row: { code: "C01" }, picture: null });
  expect(stocks.find(({ code }) => code === "C25")!.rank).toBe(16);
  expect({ asOf, incomplete, reported }).toEqual({ asOf: "2026-12-18", incomplete: false, reported: 781 });
  expect(rows).toHaveLength(10);
});

test("an incomplete newest report drives nothing: the page is the last full one's, and says its date", async () => {
  const real = pctOn;
  hole = "2026-12-18";
  const { asOf, incomplete, leaveOut, rows, lead, facts } = await homeShorts();
  hole = "";
  expect({ asOf, incomplete }).toEqual({ asOf: "2026-12-17", incomplete: true });
  expect(leaveOut).toContain("2026-12-18");
  expect(mockReport.mock.calls[0]![0]).toBe("2026-12-17");
  expect(rows.map(({ rank }) => rank)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  expect(lead!.row.code).toBe("C01");
  expect(rows[0]!.pct).toBeCloseTo(real(0, "2026-12-17"), 1);
  expect(Object.keys(facts)).toHaveLength(30);
});

test("leaves an incomplete report out of every line, high and low", async () => {
  const { leaveOut, rows } = await homeShorts();
  expect(leaveOut).toContain(HOLE);
  expect(Math.min(...rows.map(({ low }) => low))).toBeGreaterThan(14);
});

test("a row's facts are only those that are known", async () => {
  const { facts } = await homeShorts();
  expect(facts.C02).toEqual({ days: 12.3, dollars: Math.round((5500 * 19.5) / 100), price: 10 });
  expect(facts.C01).not.toHaveProperty("days");
  expect(facts).not.toHaveProperty("GEAR");
});

test("a failed report leaves the list and the day as they are", async () => {
  mockReport.mockRejectedValue(new Error("unavailable"));
  const { day, facts, reported, rows } = await homeShorts();
  expect(day!.slots).toHaveLength(2);
  expect({ facts, reported }).toEqual({ facts: {}, reported: null });
  expect(rows).toHaveLength(10);
});

test("no ranking at all leaves no day and no lead", async () => {
  mockSeries.mockResolvedValue(undefined);
  const { day, lead, rows, asOf } = await homeShorts();
  expect({ day, lead, rows, asOf }).toEqual({ day: null, lead: null, rows: [], asOf: null });
});
