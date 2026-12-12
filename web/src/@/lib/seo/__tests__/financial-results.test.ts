import { period, wesLike } from "~/@/components/stocks/__tests__/fixtures";
import { financialResultsCopy, financialResultsEnabled } from "../financial-results";

const fy = period({
  source: "asx-filing-extraction",
  sourceDocumentUrl: "https://example.test/report.pdf",
  periodType: "annual",
  periodEnd: "2026-06-30",
  fiscalYear: 2026,
  revenue: 120,
  netIncome: 10,
});
const data = { ...wesLike(), stockCode: "COL", periods: [fy] };
const copy = (row = fy, name = "Coles Group") =>
  financialResultsCopy(name, "COL", { ...data, periods: [row] });

it("only enables exact codes on the server allowlist", () => {
  const saved = process.env.SHORTED_FINANCIALS_PILOT_CODES;
  try {
    delete process.env.SHORTED_FINANCIALS_PILOT_CODES;
    expect(financialResultsEnabled("COL")).toBe(false);
    process.env.SHORTED_FINANCIALS_PILOT_CODES = " abc, col ";
    expect(financialResultsEnabled("COL")).toBe(true);
    expect(financialResultsEnabled("CO")).toBe(false);
  } finally {
    if (saved === undefined) delete process.env.SHORTED_FINANCIALS_PILOT_CODES;
    else process.env.SHORTED_FINANCIALS_PILOT_CODES = saved;
  }
});

it("uses the card's result, currency and reported period", () => {
  expect(copy()?.title).toBe("Coles Group (COL) FY26 results – revenue and profit");
  expect(copy()?.description).toContain("30 Jun 2026");
  expect(copy()?.description).toContain("in AUD");
  expect(copy({ ...fy, periodType: "half", netIncome: -1, revenue: null })?.title).toBe(
    "Coles Group (COL) HY26 results – loss",
  );
  expect(copy({ ...fy, netIncome: 0 })?.title).toContain("net income");
  expect(copy({ ...fy, fieldSources: { revenue: "markit-key-statistics" } })?.title).toBe(
    "Coles Group (COL) FY26 results – profit",
  );
  expect(copy(fy, "Commonwealth Bank of Australia")?.title).toBe(
    "Commonwealth Bank of Australia (COL) FY26 results",
  );
  expect(copy(fy, "A".repeat(60))).toBeNull();
});

it("keeps controls for ambiguous, unsupported and unsourced results", () => {
  for (const overrides of [
    { periodType: "ttm" },
    { periodEnd: "2026-02-29" },
    { fiscalYear: null },
    { sourceDocumentUrl: "" },
    { source: "yahoo-timeseries" },
    { currency: "" },
    { revenue: null, netIncome: null },
    { fiscalYear: 2020 },
  ])
    expect(copy({ ...fy, ...overrides })).toBeNull();
  expect(financialResultsCopy("Coles Group", "COL", null)).toBeNull();
  expect(
    financialResultsCopy("Coles Group", "COL", {
      ...data,
      periods: [fy, { ...fy, netIncome: -1 }],
    }),
  ).toBeNull();
});
