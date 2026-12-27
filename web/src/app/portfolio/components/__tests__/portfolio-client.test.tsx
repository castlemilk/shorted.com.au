/**
 * @jest-environment jsdom
 */
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { PortfolioClient } from "../portfolio-client";

const holdings = [
  { symbol: "LOT", shares: 5000, averagePrice: 0.315 },
  { symbol: "BHP", shares: 10, averagePrice: 50 },
];
jest.mock("../use-portfolio", () => ({
  usePortfolio: () => ({
    holdings,
    quotes: new Map([
      ["LOT", { symbol: "LOT", price: 0.225, change: 0, changePercent: 0 }],
      ["BHP", { symbol: "BHP", price: 57.62, change: 0, changePercent: 0 }],
    ]),
    shortSnapshots: new Map(),
    loadingShorts: false,
    portfolioData: { totalValue: 1701.2, totalGainLoss: -373.8, totalGainLossPercent: -18.01, topPerformer: null },
    loading: false,
    saving: false,
    addDialogOpen: false,
    setAddDialogOpen: jest.fn(),
    newHolding: { symbol: "", shares: "", averagePrice: "" },
    setNewHolding: jest.fn(),
    holdingExposures: [],
    handleAddStock: jest.fn(),
    handleRemoveStock: jest.fn(),
  }),
}));
jest.mock("../portfolio-short-brief-card", () => ({ PortfolioShortBriefCard: () => null }));
jest.mock("~/@/components/layouts/dashboard-layout", () => ({
  DashboardLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

test("gives a loss its minus and a share price its cents", () => {
  render(<PortfolioClient initialHoldings={holdings} />);
  expect(screen.getByText("-$374")).toBeInTheDocument();
  expect(screen.getByText("-$450")).toBeInTheDocument();
  expect(screen.getByText("$0.225")).toBeInTheDocument();
  expect(screen.getByText("$0.315")).toBeInTheDocument();
  expect(screen.getByText("$57.62")).toBeInTheDocument();
  expect(screen.getByText("$50.00")).toBeInTheDocument();
});
