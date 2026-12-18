import { fireEvent, render, screen } from "@testing-library/react";

import {
  InvestorPortfolioDeepDive,
  formatAudCompact,
  type InvestorHoldingSnapshot,
} from "../investor-portfolio-deep-dive";
import type { PoliticianGiftEntryRow } from "@/lib/politics/gifts-types";

const HOLDINGS: InvestorHoldingSnapshot[] = [
  {
    code: "LTR",
    company: "Liontown",
    filedName: "Mrs Georgina Hope Rinehart and Hancock Prospecting Pty Ltd",
    filingSource:
      "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03057356",
    asOf: "2026-12-01",
    current: {
      name: "Mrs Georgina Hope Rinehart and Hancock Prospecting Pty Ltd",
      form: "604",
      pct: 15.05,
      date: "2026-02-05",
      votes: "478,601,639",
      source:
        "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=03057356",
    },
    industry: "Materials",
    tags: ["lithium", "critical-minerals", "ASX200"],
    marketCapAud: 1_771_549_436,
    estimatedStakeAud: 266_618_190,
    shortPercent: 14.53,
    daysToCover: 13.0,
  },
  {
    code: "LYC",
    company: "Lynas Rare Earths",
    filedName: "Mrs Georgina Hope Rinehart, Hancock Prospecting Pty Ltd",
    filingSource:
      "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02908924",
    asOf: "2026-12-01",
    current: {
      name: "Mrs Georgina Hope Rinehart, Hancock Prospecting Pty Ltd",
      form: "604",
      pct: 8.21,
      date: "2025-01-31",
      votes: "76,764,078",
      source:
        "https://www.asx.com.au/asx/v2/statistics/displayAnnouncement.do?display=pdf&idsId=02908924",
    },
    industry: "Materials",
    tags: ["rare-earths", "critical-minerals"],
    marketCapAud: 6_500_000_000,
    estimatedStakeAud: 533_650_000,
    shortPercent: 7.42,
    daysToCover: 6.2,
  },
];

const MENTIONS: PoliticianGiftEntryRow[] = [
  {
    slug: "pauline-hanson",
    displayName: "Pauline Hanson",
    partyAb: "",
    chamber: "senate",
    division: "",
    memberState: "QLD",
    itemNo: 12,
    itemLabel: "Sponsored travel",
    holder: "self",
    holderLabel: "Self",
    declaredText:
      "Return flights from Brisbane to Florida 26/10/2025 - 11/11/2025. Hancock Prospecting Pty Ltd. Hospitality Mrs G Rinehart 27/10/2025 - 11/11/2025",
    secondaryText: "",
    stockCode: "",
    companyName: "",
    declaredFrom: "2025-12-16",
    declaredFromLabel: "16 Dec 2025",
    declaredFromKnown: true,
    declaredTo: "",
    declaredToLabel: "",
    currentlyDeclared: true,
    sourceUrl: "https://www.aph.gov.au/senate-example.pdf",
  },
];

describe("InvestorPortfolioDeepDive", () => {
  it("formats AUD stake amounts compactly and preserves missing values", () => {
    expect(formatAudCompact(null)).toBe("-");
    expect(formatAudCompact(0)).toBe("-");
    expect(formatAudCompact(266_618_190)).toBe("A$266.6M");
    expect(formatAudCompact(1_250_000_000)).toBe("A$1.25B");
  });

  it("renders estimated portfolio value, short-interest overlay, sorting, and parliamentary mentions", () => {
    render(
      <InvestorPortfolioDeepDive
        investorName="Gina Rinehart"
        holdings={HOLDINGS}
        parliamentaryMentions={MENTIONS}
        parliamentaryQuery="Rinehart"
      />,
    );

    expect(screen.getByText("A$800.3M")).toBeInTheDocument();
    expect(screen.getAllByText("14.53%").length).toBeGreaterThan(0);
    expect(screen.getByText("13.0 days to cover · ASIC")).toBeInTheDocument();
    expect(screen.getByText("Pauline Hanson")).toBeInTheDocument();
    expect(
      screen.getByText(/Return flights from Brisbane to Florida/i),
    ).toBeInTheDocument();

    // Sort by short % should place LTR first in tbody
    fireEvent.click(screen.getByRole("button", { name: "Short %" }));
    const rows = screen.getAllByRole("row");
    expect(rows[1]).toHaveTextContent("LTR");
  });
});
