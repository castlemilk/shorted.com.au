/** @jest-environment node */
import { companiesOf, layOutGlobe, sizeOf } from "../industry-globe";

const stock = (productCode: string, percentageShorted: number, more = {}) => ({
  productCode,
  name: `${productCode} LIMITED`,
  percentageShorted,
  totalProductInIssue: 1_000_000,
  securityType: "ordinary",
  industry: "Materials",
  marketCap: 4_000_000_000,
  ...more,
});
const now = {
  date: "2026-12-21",
  stocks: [
    stock("LYC", 17.38),
    stock("3DA", 1.43, { marketCap: 288_500_000 }),
    stock("CBA", 2.8, { industry: "Banks" }),
    stock("PLS", 13, { totalProductInIssue: 2_000_000 }),
    stock("NEW", 0.5, { marketCap: 0, industry: "Not Applic" }),
  ],
};
const before = { date: "2026-11-23", stocks: [stock("LYC", 15.62), stock("CBA", 2.9), stock("PLS", 6)] };

it("carries each company with its figures, its industry and its place", async () => {
  const breathe = jest.fn(() => Promise.resolve());
  const data = await layOutGlobe(now, before, breathe);
  expect([data.asOf, data.since]).toEqual(["2026-12-21", "2026-11-23"]);
  expect(data.industries.map(({ name, slug }) => [name, slug])).toEqual([
    ["Banks", "banks"],
    ["Materials", "materials"],
    ["Not classified", "other"],
  ]);
  const byCode = new Map(companiesOf(data).map((company) => [company.code, company]));
  expect(byCode.get("LYC")).toMatchObject({ industry: 1, pct: 17.38, change: 1.76, cap: 4000 });
  // The report's own share count gives the size, so a company with many units a share is not blown up.
  expect(byCode.get("3DA")!.cap).toBe(288.5);
  // Twice the shares on issue, and one with no earlier report: neither is a change in short selling.
  expect(byCode.get("PLS")!.change).toBeNull();
  expect(byCode.get("NEW")).toMatchObject({ change: null, cap: null, industry: 2 });
  for (const { site } of byCode.values()) expect(Math.hypot(...site.p)).toBeCloseTo(1, 3);
  // It stops between rounds, so that the server can answer others.
  expect(breathe.mock.calls.length).toBeGreaterThan(50);
});

it("draws without an earlier report", async () => {
  const data = await layOutGlobe(now, null);
  expect(data.since).toBeNull();
  expect(companiesOf(data).every(({ change }) => change === null)).toBe(true);
});

it("gives four times the company twice the area, and the smallest one that can be seen", () => {
  expect(sizeOf(4000) / sizeOf(1000)).toBeCloseTo(2);
  expect(sizeOf(1)).toBe(sizeOf(10));
});
