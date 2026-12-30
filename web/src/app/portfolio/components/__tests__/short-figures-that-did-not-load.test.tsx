import { render, screen } from "@testing-library/react";
import { PortfolioBrief } from "~/@/components/uplift/ideas/portfolio-brief";
import {
  shortsNotLoaded,
  summarizePortfolioShortExposure,
  type HoldingShortExposure,
} from "../portfolio-short-brief";
import { PortfolioShortBriefCard } from "../portfolio-short-brief-card";

jest.mock("../portfolio-digest-dialog", () => ({ PortfolioDigestDialog: () => null }));
jest.mock("../use-portfolio-brief", () => ({
  usePortfolioBrief: (exposures: HoldingShortExposure[]) => ({
    summary: summarizePortfolioShortExposure(exposures),
    exportGate: { usage: { used: 0, limit: 3 }, blockedGate: null, dismissGate: jest.fn() },
    isPremium: false,
  }),
}));

const holding = (symbol: string, shortPct: number | null): HoldingShortExposure => ({
  symbol,
  shares: 10,
  marketValue: 100,
  shortPct,
  change30dPp: shortPct === null ? null : 0.1,
  asOfDate: null,
});

describe.each([
  ["today's look", PortfolioShortBriefCard],
  ["the new look", PortfolioBrief],
])("short figures on the portfolio, %s", (_, Brief) => {
  it("says that they did not load, and claims nothing about what is rising", () => {
    render(
      <Brief exposures={[holding("BHP", null)]} loadingShorts={false} failedShorts={["BHP"]} />,
    );
    expect(screen.getByText(shortsNotLoaded(["BHP"]))).toBeInTheDocument();
    expect(screen.queryByText(/No reading yet|None up|No holdings up/)).toBeNull();
  });

  it("names the one that did not load beside those that did", () => {
    render(
      <Brief
        exposures={[holding("BHP", 1.2), holding("PLS", null)]}
        loadingShorts={false}
        failedShorts={["PLS"]}
      />,
    );
    expect(screen.getByText(shortsNotLoaded(["PLS"]))).toBeInTheDocument();
    expect(screen.getByText(/None up|No holdings up/)).toBeInTheDocument();
  });

  it("says nothing of it for a stock that has no reading", () => {
    render(<Brief exposures={[holding("NEW", null)]} loadingShorts={false} />);
    expect(screen.queryByText(/did not load/i)).toBeNull();
  });
});
