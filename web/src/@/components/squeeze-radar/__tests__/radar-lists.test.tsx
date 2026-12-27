import { render, screen, within } from "@testing-library/react";
import { CapitalRaisingsExplorer } from "@/components/capital-raisings/capital-raisings-explorer";
import type { CapitalRaisingRow, SqueezeRadarRow } from "~/server/radars";
import { SqueezeRadarExplorer } from "../squeeze-radar-explorer";

jest.mock("~/@/hooks/use-feature-gate", () => ({
  useFeatureGate: () => ({
    tier: "pro",
    blockedGate: null,
    attemptUse: () => true,
    dismissGate: jest.fn(),
    usage: { used: 0, limit: 1 },
  }),
}));
jest.mock("~/@/components/funnel/radar-row-gate", () => ({
  RadarRowGate: () => null,
  visibleRadarRowLimit: () => Infinity,
}));

const stock = {
  stockCode: "PLS",
  companyName: "PLS Group",
  industry: "Materials",
  shortPercent: 13.2,
  daysToCover: 9.1,
  insiderBuys90d: 1,
  insiderSells90d: 0,
  grossShortPctT1: null,
  estimatedQuartersFunding: null,
  isCashFlowPositive: true,
} as SqueezeRadarRow;

describe("the squeeze radar", () => {
  it("has no column for daily short sales until there are some", () => {
    const { rerender } = render(<SqueezeRadarExplorer items={[stock]} methodology="" />);
    expect(screen.queryByText(/T\+1 Gross/)).toBeNull();
    rerender(<SqueezeRadarExplorer items={[{ ...stock, grossShortPctT1: 0.4 }]} methodology="" />);
    expect(screen.getByRole("columnheader", { name: "T+1 Gross" })).toBeInTheDocument();
  });

  it("leads to an alert that can fire", () => {
    render(<SqueezeRadarExplorer items={[stock]} methodology="" />);
    expect(screen.getByRole("link", { name: /Track/ })).toHaveAttribute(
      "href",
      "/alerts?stock=PLS&condition=short-interest-rises&threshold=1",
    );
  });

  it("does not call a failed read an empty market", () => {
    render(<SqueezeRadarExplorer items={[]} methodology="" failed />);
    expect(screen.getByText(/did not load/)).toBeInTheDocument();
    expect(screen.queryByText("0")).toBeNull();
    expect(screen.queryByText(/No ASX stocks match/)).toBeNull();
  });
});

describe("capital raisings", () => {
  const raising = {
    stockCode: "ABC",
    companyName: "ABC Mining",
    industry: "Materials",
    announcementDate: "2026-12-18",
    raisingType: "placement",
    headline: "Placement of $20m to fund drilling",
    sourceUrl: "",
    shortPercent: 1.2,
    estimatedQuartersFunding: 2,
    isCashFlowPositive: false,
  } as unknown as CapitalRaisingRow;

  it("puts the announcement under its stock on a phone", () => {
    render(<CapitalRaisingsExplorer items={[raising]} methodology="" />);
    const cell = screen.getByRole("link", { name: "ABC" }).closest("td")!;
    expect(within(cell).getByText(/Placement of \$20m/).closest(".sm\\:hidden")).not.toBeNull();
  });

  it("does not call a failed read an empty list", () => {
    render(<CapitalRaisingsExplorer items={[]} methodology="" failed />);
    expect(screen.getByText(/did not load/)).toBeInTheDocument();
    expect(screen.queryByText("0")).toBeNull();
  });
});
