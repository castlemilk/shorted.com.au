/** @jest-environment node */
const mockTop = jest.fn();
const mockDates = jest.fn();
const mockReport = jest.fn();
jest.mock("~/app/actions/getTopShorts", () => ({ getTopShortsSummary: (...args: unknown[]) => mockTop(...args) as unknown }));
jest.mock("~/app/actions/market/getMarketByDate", () => ({
  getAvailableDates: (...args: unknown[]) => mockDates(...args) as unknown,
  getMarketByDateStrict: (date: string) => mockReport(date) as unknown,
}));
jest.mock("~/app/actions/shared-read", () => ({
  sharedRead: (_key: string[], _revalidate: number, read: () => Promise<unknown>) => read(),
}));
jest.mock("~/app/actions/stockPageCache", () => ({ shortsLatestCacheTags: () => ["shorts-latest"] }));

import { getShortLevels, monthsBefore } from "../getShortLevels";

const DAYS: Record<string, string> = { "": "2026-12-31", "2026-12-01": "2026-11-30", "2026-10-01": "2026-09-30", "2026-07-01": "2026-06-30", "2026-01-01": "2025-12-31" };
const stock = (productCode: string, percentageShorted: number, totalProductInIssue: number) => ({ productCode, percentageShorted, totalProductInIssue });

beforeEach(() => {
  jest.clearAllMocks();
  mockTop.mockResolvedValue({ timeSeries: [{ productCode: "AAA", name: "AAA LIMITED", latestShortPosition: 11 }, { productCode: "NEW", name: "NEW LIMITED", latestShortPosition: 6 }] });
  mockDates.mockImplementation((_limit: number, before = "") => Promise.resolve({ dates: [DAYS[before as string]].filter(Boolean) }));
  mockReport.mockImplementation((date: string) =>
    Promise.resolve({ stocks: date === "2026-12-31" ? [stock("AAA", 11.2, 1000), stock("NEW", 6, 500)] : [stock("AAA", 8, date === "2025-12-31" ? 700 : 950)] }),
  );
});

it("finds each period's report on the day itself or the last one before it", () => {
  expect([monthsBefore("2026-12-31", 1), monthsBefore("2026-12-31", 3), monthsBefore("2026-03-31", 1), monthsBefore("2026-01-15", 1), monthsBefore("2028-02-29", 12)]).toEqual([
    "2026-12-01",
    "2026-10-01",
    "2026-03-01",
    "2025-12-16",
    "2027-03-01",
  ]);
});

it("gives each company's percent now and then, and says where its shares changed too much to compare", async () => {
  const data = await getShortLevels();
  expect([data.asOf, data.dates]).toEqual(["2026-12-31", ["2026-11-30", "2026-09-30", "2026-06-30", "2025-12-31"]]);
  const [first, fresh] = data.rows;
  expect(first).toMatchObject({ code: "AAA", now: 11.2 });
  expect(first!.then).toEqual([{ pct: 8, like: true }, { pct: 8, like: true }, { pct: 8, like: true }, { pct: 8, like: false }]);
  expect(fresh!.then[0]).toEqual({ pct: null, like: true });
});

it("fails rather than hold a chart with a report missing", async () => {
  mockReport.mockImplementation((date: string) => Promise.resolve(date === "2026-09-30" ? null : { stocks: [stock("AAA", 8, 950)] }));
  await expect(getShortLevels()).rejects.toThrow("no report for 2026-09-30");
  mockTop.mockResolvedValue(undefined);
  await expect(getShortLevels()).rejects.toThrow("no companies");
});
