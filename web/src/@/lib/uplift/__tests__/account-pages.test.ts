import { reportLine } from "../account-pages";

const stock = (productCode: string, latestShortPosition: number, points: [string, number][]) => ({
  productCode,
  name: `${productCode} LIMITED ORDINARY`,
  latestShortPosition,
  points: points.map(([day, shortPosition]) => ({
    timestamp: `${day}T00:00:00Z`,
    shortPosition,
    totalProductInIssue: 1000,
  })),
});

describe("the report beside the sign-in form", () => {
  it("names the most shorted stock of the newest report, and where it stood", () => {
    const line = reportLine([
      stock("LYC", 17.17, [["2026-11-18", 15], ["2026-12-16", 17.17]]),
      stock("LOT", 17.15, [["2026-11-18", 16.5], ["2026-12-16", 17.15]]),
    ]);
    expect(line?.kicker).toBe("ASIC report, 16 Dec 2026");
    expect(line?.title).toMatch(/is the most shorted stock on the ASX, at 17\.17%\.$/);
    expect(line?.sub).toBe("It was 15.00% on 18 Nov.");
  });

  it("passes over a stock whose last report is older", () => {
    const line = reportLine([
      stock("OLD", 30, [["2026-10-01", 29], ["2026-11-20", 30]]),
      stock("LYC", 17.17, [["2026-11-18", 15], ["2026-12-16", 17.17]]),
    ]);
    expect(line?.title).toContain("17.17%");
  });

  it("says nothing of a start it has no figure for", () => {
    expect(reportLine([stock("LYC", 17.17, [["2026-12-16", 17.17]])])).not.toHaveProperty("sub");
    expect(reportLine([stock("LYC", 17.17, [])])).toBeNull();
    expect(reportLine([])).toBeNull();
  });
});
