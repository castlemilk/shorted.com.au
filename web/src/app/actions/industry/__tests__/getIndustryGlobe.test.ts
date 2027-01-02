/** @jest-environment node */
const mockDates = jest.fn();
const mockReport = jest.fn();
jest.mock("~/app/actions/market/getMarketByDate", () => ({
  getAvailableDates: (...args: unknown[]) => mockDates(...args) as unknown,
  getMarketByDate: (...args: unknown[]) => mockReport(...args) as unknown,
}));
const mockShared = jest.fn();
jest.mock("~/app/actions/shared-read", () => ({
  sharedRead: (key: string[], revalidate: number, read: () => Promise<unknown>, tags: string[]) => {
    mockShared(key, revalidate, tags);
    return read();
  },
}));
jest.mock("~/app/actions/stockPageCache", () => ({ shortsLatestCacheTags: () => ["shorts-latest"] }));

import { getIndustryGlobe } from "../getIndustryGlobe";

const DATES = ["2026-12-21", "2026-12-18", "2026-12-08", "2026-11-24", "2026-11-23", "2026-11-20"];
const report = (pct: number) => ({
  stocks: [
    ...Array.from({ length: 20 }, (_, i) => ({
      productCode: `AA${String.fromCharCode(65 + i)}`,
      name: `Company ${i}`,
      percentageShorted: pct + i / 100,
      totalProductInIssue: 1_000_000n,
      marketCap: 1e9,
      industry: i % 2 ? "Energy" : "Banks",
      securityType: "ordinary",
    })),
    { productCode: "IVV", name: "S&P 500 ETF", percentageShorted: 1, securityType: "etf", marketCap: 1e9 },
  ],
});

beforeEach(() => {
  jest.clearAllMocks();
  mockDates.mockResolvedValue({ dates: DATES });
});

it("draws the newest whole report against one four weeks before, funds left out", async () => {
  mockReport.mockImplementation((date: string) => Promise.resolve(report(date === "2026-11-23" ? 4 : 5)));
  const data = await getIndustryGlobe();
  expect([data.asOf, data.since]).toEqual(["2026-12-21", "2026-11-23"]);
  expect(data.companies).toHaveLength(20);
  expect(data.companies.every((row) => row[4] === 1)).toBe(true);
  expect(mockReport).toHaveBeenCalledWith("2026-12-21", 1000, 0);
  expect(mockShared).toHaveBeenCalledWith(["industry-globe", "v1"], 21_600, ["shorts-latest"]);
});

it("uses the report before when the newest is missing filings or did not load", async () => {
  mockReport.mockImplementation((date: string) => Promise.resolve(report(date === "2026-12-21" ? 3 : 5)));
  expect((await getIndustryGlobe()).asOf).toBe("2026-12-18");
  mockReport.mockImplementation((date: string) =>
    date === "2026-12-21" ? Promise.reject(new Error("down")) : Promise.resolve(report(5)),
  );
  expect((await getIndustryGlobe()).asOf).toBe("2026-12-18");
});

it("fails rather than hold an empty globe", async () => {
  mockReport.mockResolvedValue(undefined);
  await expect(getIndustryGlobe()).rejects.toThrow("no report");
});
