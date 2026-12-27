/**
 * @jest-environment jsdom
 */
import "@testing-library/jest-dom";
import { render, screen, within } from "@testing-library/react";
import FundPage from "../(pages)/ownership/funds/[fund]/page";

jest.mock("~/app/ownership/funds/[fund]/page", () => ({ generateMetadata: jest.fn() }));
jest.mock("~/app/actions/ownershipFunds", () => ({
  compareFundSnapshots: jest.fn(),
  loadFundPortfolio: jest.fn(),
  resolveChangeSelection: jest.fn(),
  resolveFundSelection: jest.fn(),
}));
jest.mock("~/app/actions/config", () => ({ bailOnEmptyRender: jest.fn() }));
jest.mock("~/@/components/ownership/funds/fund-portfolio-map", () => ({ FundPortfolioMap: () => null }));
jest.mock("~/@/components/ownership/funds/fund-changes-table", () => ({ FundChangesTable: () => null }));
jest.mock("~/@/components/ownership/funds/fund-rail", () => ({ FundRail: () => null }));
jest.mock("~/@/components/ownership/funds/url-tabs", () => ({ UrlTabs: () => null }));
jest.mock("~/@/lib/ownership/read-fund", () => ({
  readFund: () =>
    Promise.resolve({
      missing: false,
      fund: {
        key: "SMPL",
        ticker: "SMPL",
        name: "Example ASX 200 ETF",
        institutionName: "Example Index Funds",
        institutionSlug: "example-index-funds",
        kind: "etf",
        asAt: "2026-12-21",
        snapshotDates: ["2026-12-21"],
        holdingsTotal: 100,
        top10Pct: 48.7,
        sectorWeights: [],
        holdings: [],
        sourceUrl: "",
      },
    }),
}));

// "Holdings" stood over "2026-12-": a date, cut, where a count was expected.
test("a fund says which day its holdings are of, as a date that a reader knows", async () => {
  render(await FundPage({ params: Promise.resolve({ fund: "smpl" }) }));
  const summary = within(screen.getByRole("region", { name: "Summary" }));
  expect(summary.getByText("Holdings as at").nextSibling).toHaveTextContent("21 Dec 2026");
  expect(summary.queryByText("Holdings")).not.toBeInTheDocument();
});
