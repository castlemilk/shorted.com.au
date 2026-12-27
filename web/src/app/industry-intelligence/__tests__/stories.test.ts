import { loadStories, threeMonthChange } from "../stories";

const NOW = "2026-12-27T00:00:00Z";
const points = [
  { timestamp: "2026-01-05T00:00:00Z", shortPosition: 2 },
  { timestamp: "2026-09-21T00:00:00Z", shortPosition: 10.24 },
  { timestamp: "2026-12-18T00:00:00Z", shortPosition: 17.07 },
];
let series: unknown = { timeSeries: [{ productCode: "LYC", name: "Lynas", points }] };
jest.mock("~/app/actions/industry/getIndustryData", () => ({
  getIndustryData: async () => [{ name: "Materials", slug: "materials", stockCount: 1, avgShortPercent: 17.07, totalShortPercent: 17.07, topStock: null }],
  getIndustryStocks: async () => ({ industry: null, stocks: [{ code: "LYC", name: "LYC", shortPercent: 17.07 }] }),
}));
jest.mock("~/app/actions/getTopShorts", () => ({
  getTopShortsSummary: async () => ({ timeSeries: [] }),
  getTopShortsByCodes: async () => series,
}));
jest.mock("~/app/actions/company-logo-availability", () => ({ getVerifiedCompanyLogoUrls: async () => new Map() }));
jest.mock("~/app/actions/getIndustryIntelligence", () => ({ getIndustryIntelligenceSnapshot: async () => null }));

beforeEach(() => jest.useFakeTimers({ now: new Date(NOW), doNotFake: ["nextTick", "setImmediate"] }));
afterEach(() => jest.useRealTimers());

test("dates the figures by the newest report, never by today, and measures three months", async () => {
  const [story] = await loadStories();
  expect(story!.shortSignals.source.asAt).toBe("2026-12-18");
  expect(story!.topShortedStocks[0]!.change).toBeCloseTo(6.83);
  expect(story!.shortSignals.risingCount).toBe(1);
});

test("gives neither a date nor a change when the reports did not load", async () => {
  series = null;
  const [story] = await loadStories();
  expect(story!.shortSignals.source.asAt).toBeNull();
  expect(story!.topShortedStocks[0]!.change).toBeNull();
});

test("needs two reports for a change", () => {
  expect(threeMonthChange([{ date: "2026-12-18", value: 4 }], 4)).toBeUndefined();
});
