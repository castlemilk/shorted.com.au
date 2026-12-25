import type { ReportListEntry } from "~/app/actions/reports/getReportData";
import { byDate, toBareRow, toReportRow } from "../reports";

jest.mock("~/app/actions/reports/getReportData", () => ({}));

const report = (over: Partial<ReportListEntry>): ReportListEntry => ({
  slug: "2026-W50",
  reportType: "weekly",
  headline: "Shorts build in lithium",
  summary: "",
  reportDate: "2026-12-07",
  maxShortPct: 17.12,
  maxShortCode: "LYC",
  totalStocksShorted: 692,
  qualityScore: 1,
  topCodes: ["LYC", "LOT", "DRO", "WTC", "NXT"],
  topLogoUrls: [],
  ...over,
});

describe("a report as a row", () => {
  it("names its period and links to its own address", () => {
    expect(toReportRow(report({}))).toMatchObject({
      href: "/reports/weekly/10-most-shorted-asx-stocks-week-50-2026",
      kind: "weekly",
      period: "Week 50, 2026",
      most: "LYC 17.1%",
      stocks: 692,
      codes: ["LYC", "LOT", "DRO", "WTC"],
    });
    expect(toReportRow(report({ slug: "2026-11", reportType: "monthly" }))).toMatchObject({
      href: "/reports/monthly/2026-11",
      kind: "monthly",
      period: "November 2026",
    });
  });

  it("leaves out figures an older report lacks", () => {
    const row = toReportRow(report({ maxShortCode: "", totalStocksShorted: 0, headline: "" }));
    expect(row).toMatchObject({ title: "Week 50, 2026 short selling report" });
    expect(row.most).toBeUndefined();
    expect(row.stocks).toBeUndefined();
  });

  it("can be made from a period alone", () => {
    expect(toBareRow("yearly", "2025")).toMatchObject({
      href: "/reports/yearly/2025",
      period: "2025 Year in Review",
      codes: [],
    });
  });

  it("puts the newest first, whatever its kind", () => {
    const order = byDate([
      report({ slug: "2026-W49", reportDate: "2026-11-30" }),
      report({ slug: "2026-11", reportType: "monthly", reportDate: "2026-12-01" }),
      report({ slug: "old", reportDate: "" }),
      report({}),
    ]);
    expect(order.map(({ slug }) => slug)).toEqual(["2026-W50", "2026-11", "2026-W49", "old"]);
  });
});
