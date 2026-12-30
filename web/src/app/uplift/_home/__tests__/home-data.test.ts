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
jest.mock("~/app/actions/reports/getReportData", () => ({}));

const DAY = 86_400_000;
/** Trading days back from the last report. */
const days = Array.from({ length: 60 }, (_, i) => new Date(Date.parse("2026-12-18") - i * DAY))
  .filter((date) => date.getUTCDay() % 6)
  .map((date) => date.toISOString().slice(0, 10));
const codes = Array.from({ length: 30 }, (_, i) => `C${String(i + 1).padStart(2, "0")}`);
const HOLE = "2026-12-14";
/** C25 jumps on the last day, and on one day most filings are missing. */
const pctOn = (i: number, day: string) => {
  const usual = 20 - i * 0.5 + (i % 2 ? 0.01 : -0.01) * days.indexOf(day);
  if (day === HOLE && i !== 4) return usual / 2;
  return i === 24 && day === "2026-12-18" ? usual + 5 : usual;
};
const byRank = (day: string) =>
  codes
    .map((code, i) => ({ code, i, pct: pctOn(i, day) }))
    .sort((a, b) => b.pct - a.pct);

beforeEach(() => {
  mockSeries.mockResolvedValue({
    timeSeries: byRank("2026-12-18").map(({ code, i, pct }) => ({
      productCode: code,
      name: `${code} LIMITED`,
      latestShortPosition: pct,
      points: days
        .map((day) => ({ timestamp: `${day}T00:00:00Z`, shortPosition: pctOn(i, day) }))
        .reverse(),
    })),
  });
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

test("tells the newest report's story, with funds out of the places", async () => {
  const { story, reported, rows, stocks } = await homeShorts();
  expect(story).toMatchObject({ kind: "move", date: "2026-12-18", since: "2026-12-17", lead: { code: "C25", from: 25, to: 16 } });
  // The place in the story is the place in the list.
  expect(stocks.find(({ code }) => code === "C25")!.rank).toBe(16);
  expect(reported).toBe(781);
  expect(rows).toHaveLength(10);
});

test("leaves an incomplete report out of every line, high and low", async () => {
  const { leaveOut, rows } = await homeShorts();
  expect(leaveOut).toContain(HOLE);
  expect(Math.min(...rows.map(({ low }) => low))).toBeGreaterThan(14);
});

test("compares with the last good report when the one before was incomplete", async () => {
  const real = mockReport.getMockImplementation()!;
  mockReport.mockImplementation(async (date: string) => {
    const answer = (await real(date)) as { previousDate: string };
    return date === "2026-12-18" ? { ...answer, previousDate: HOLE } : answer;
  });
  expect((await homeShorts()).story).toMatchObject({ kind: "move", since: "2026-12-11", lead: { code: "C25" } });
});

test("a row's facts are only those that are known", async () => {
  const { facts } = await homeShorts();
  expect(facts.C02).toEqual({ days: 12.3, dollars: Math.round((5500 * 19.5) / 100), price: 10 });
  expect(facts.C01).not.toHaveProperty("days");
  expect(facts).not.toHaveProperty("GEAR");
});

test("a failed report leaves the list as it is, without a story", async () => {
  mockReport.mockRejectedValue(new Error("unavailable"));
  const { story, facts, reported, rows } = await homeShorts();
  expect({ story, facts, reported }).toEqual({ story: null, facts: {}, reported: null });
  expect(rows).toHaveLength(10);
});
