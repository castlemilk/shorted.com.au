/** @jest-environment node */
const mockList = jest.fn();
const mockOne = jest.fn();
jest.mock("~/app/actions/getOwnership", () => ({
  listInstitutions: (...args: unknown[]) => mockList(...args) as unknown,
  getInstitution: (slug: string) => mockOne(slug) as unknown,
}));
const mockReport = jest.fn();
jest.mock("~/app/actions/market/getMarketByDate", () => ({
  getAvailableDates: () => Promise.resolve({ dates: ["2026-12-29", "2026-12-31", "2026-12-30"] }),
  getMarketByDate: (date: string) => mockReport(date) as unknown,
}));
jest.mock("~/app/actions/shared-read", () => ({
  sharedRead: (_key: string[], _revalidate: number, read: () => Promise<unknown>) => read(),
}));
jest.mock("~/app/actions/stockPageCache", () => ({ shortsLatestCacheTags: () => ["shorts-latest"] }));

import { getOwnershipFlow } from "../getOwnershipFlow";

const stock = (productCode: string, marketCap: number) => ({ productCode, marketCap, totalProductInIssue: 1_000_000_000 });
const held = (stockCode: string) => ({
  stockCode,
  companyName: stockCode,
  industry: "Health Care Equipment & Services",
  votingPowerPct: 5,
  votes: 50_000_000n,
  hasVotes: true,
  announcedOn: "2026-11-30",
});

beforeEach(() => {
  jest.clearAllMocks();
  mockList.mockResolvedValue({ institutions: [{ slug: "aus", kind: "super_fund", substantialPositions: 2 }] });
  mockOne.mockResolvedValue({ institution: { slug: "aus", name: "Aus", kind: "super_fund" }, positions: [held("AAA"), held("BBB")] });
  mockReport.mockImplementation((date: string) =>
    Promise.resolve({ stocks: date === "2026-12-31" ? [stock("AAA", 2e9)] : [stock("AAA", 9e9), stock("BBB", 4e9)] }),
  );
});

it("prices a stake from the newest report, and from the one before where a company is missing from it", async () => {
  const data = await getOwnershipFlow();
  expect(data.stakes.map(([, code, , , , value]) => [code, value])).toEqual([["AAA", 100], ["BBB", 200]]);
  expect([data.pricedOn, data.industries]).toEqual(["2026-12-31", ["Health care"]]);
});

it("fails rather than hold a chart with an institution missing, or with no prices", async () => {
  mockOne.mockResolvedValue(undefined);
  await expect(getOwnershipFlow()).rejects.toThrow("could not read an institution");
  mockReport.mockResolvedValue(undefined);
  await expect(getOwnershipFlow()).rejects.toThrow("no prices");
});

it("fails when the directory did not load", async () => {
  mockList.mockResolvedValue(undefined);
  await expect(getOwnershipFlow()).rejects.toThrow("nothing to draw");
});
