import { render, screen } from "@testing-library/react";
import { MarqueeInvestorSpotlight } from "../traders/marquee-investor-spotlight";
import {
  InvestorPortfolioDeepDive,
  type AecDonationCrossLink,
  type InvestorHoldingSnapshot,
} from "../traders/investor-portfolio-deep-dive";

describe("MarqueeInvestorSpotlight", () => {
  it("renders the four featured Australian investor dossier cards and cross-market badge", () => {
    render(<MarqueeInvestorSpotlight />);

    expect(
      screen.getByRole("region", { name: "Featured Australian investor dossiers" }),
    ).toBeInTheDocument();

    expect(screen.getByText("Gina Rinehart")).toBeInTheDocument();
    expect(screen.getByText("Andrew and Nicola Forrest")).toBeInTheDocument();
    expect(screen.getByText("Kerry Stokes")).toBeInTheDocument();
    expect(screen.getByText("Chris Ellison")).toBeInTheDocument();

    expect(screen.getByText("US 13F · US$5.75B")).toBeInTheDocument();
    expect(screen.getAllByText("AEC Funding").length).toBeGreaterThanOrEqual(4);
    expect(screen.getAllByText("APH Gifts").length).toBeGreaterThanOrEqual(2);

    const alertsLink = screen.getByRole("link", {
      name: /Track Form 603 \/ 604 \/ 605 alerts/i,
    });
    expect(alertsLink).toHaveAttribute(
      "href",
      "/alerts?condition=substantial-holder",
    );
  });
});

describe("InvestorPortfolioDeepDive filing alerts and AEC funding", () => {
  const holdings: InvestorHoldingSnapshot[] = [
    {
      code: "WCN",
      company: "White Cliff Minerals Limited",
      filedName: "Hancock Prospecting Pty Ltd",
      filingSource: "https://www.asx.com.au/asxpdf/20260401/pdf/test.pdf",
      asOf: "2026-04-01",
      current: {
        name: "Hancock Prospecting Pty Ltd",
        form: "604",
        pct: 12.5,
        date: "2026-04-01",
      },
      industry: "Materials",
      tags: ["Materials"],
      marketCapAud: 100_000_000,
      estimatedStakeAud: 12_500_000,
      shortPercent: 1.4,
      daysToCover: 2.1,
    },
  ];

  const aecDonations: AecDonationCrossLink[] = [
    {
      donorName: "Hancock Prospecting Pty Ltd",
      totalCents: 15_000_000,
      receiptCount: 3,
      recipients: [
        { partyGroup: "Liberal Party", amountCents: 10_000_000 },
        { partyGroup: "National Party", amountCents: 5_000_000 },
      ],
    },
  ];

  it("renders per-ticker substantial-holder alert links and AEC party funding receipts", () => {
    render(
      <InvestorPortfolioDeepDive
        investorName="Gina Rinehart"
        holdings={holdings}
        aecDonations={aecDonations}
        aecFinancialYear="2024-25"
        aecCensoringNote="Amounts below the statutory disclosure threshold are not itemised."
      />,
    );

    expect(
      screen.getByRole("link", { name: "Alert WCN" }),
    ).toHaveAttribute("href", "/alerts?stock=WCN&condition=substantial-holder");
    expect(
      screen.getByRole("link", { name: /All filing alerts/i }),
    ).toHaveAttribute("href", "/alerts?condition=substantial-holder");

    const aecSection = screen.getByRole("region", {
      name: "AEC party funding receipts linked to this investor group",
    });
    expect(aecSection).toBeInTheDocument();
    expect(
      screen.getByText("AEC party funding receipts (FY 2024-25)"),
    ).toBeInTheDocument();
    expect(screen.getByText("A$150K")).toBeInTheDocument();
    expect(screen.getByText("3 receipts")).toBeInTheDocument();
    expect(screen.getByText(/Liberal Party:/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Open AEC Funding Explorer/i }),
    ).toHaveAttribute("href", "/politicians/donations");
  });
});
