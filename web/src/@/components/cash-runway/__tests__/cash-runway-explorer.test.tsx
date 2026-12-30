import { fireEvent, render, screen, within } from "@testing-library/react";

import {
  buildCashRunwayCsv,
  CASH_RUNWAY_CSV_SOURCE,
  CashRunwayExplorer,
  type AppendixCashRunwayRow,
} from "../cash-runway-explorer";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const ROWS: AppendixCashRunwayRow[] = [
  {
    stockCode: "ACM",
    companyName: "Acme Cloud Software Limited",
    industry: "Software & Services",
    formType: "appendix_4c",
    quarterEndDate: "2026-09-30",
    announcementDate: "2026-10-29",
    announcementHeadline: "Appendix 4C - Quarterly Cash Flow Report",
    sourceUrl: "https://announcements.asx.com.au/asxpdf/20261029/pdf/acm.pdf",
    netOperatingCashFlowAud: -4_250_000,
    cashAndEquivalentsAud: 4_950_000,
    unusedFinancingAud: 1_000_000,
    totalAvailableFundingAud: 5_950_000,
    estimatedQuartersFunding: 1.4,
    isCashFlowPositive: false,
    currency: "AUD",
    unitMultiplier: 1000,
    shortPercent: 6.45,
  },
  {
    stockCode: "PFM",
    companyName: "Pilbara Frontier Minerals Ltd",
    industry: "Materials",
    formType: "appendix_5b",
    quarterEndDate: "2026-09-30",
    announcementDate: "2026-10-30",
    announcementHeadline: "Quarterly Activities/Appendix 5B Cash Flow Report",
    sourceUrl: "https://announcements.asx.com.au/asxpdf/20261030/pdf/pfm.pdf",
    netOperatingCashFlowAud: -1_800_000,
    cashAndEquivalentsAud: 11_200_000,
    unusedFinancingAud: 2_800_000,
    totalAvailableFundingAud: 14_000_000,
    estimatedQuartersFunding: 2.8,
    isCashFlowPositive: false,
    currency: "USD",
    unitMultiplier: 1000,
    shortPercent: 3.2,
  },
  {
    stockCode: "CFP",
    companyName: "Cash Flow Positive Tech Ltd",
    industry: "Not Applic",
    formType: "appendix_4c",
    quarterEndDate: "2026-09-30",
    announcementDate: "2026-10-27",
    announcementHeadline: "Appendix 4C Quarterly Cash Flow Report",
    sourceUrl: "https://announcements.asx.com.au/asxpdf/20261027/pdf/cfp.pdf",
    netOperatingCashFlowAud: 2_450_000,
    cashAndEquivalentsAud: 18_300_000,
    unusedFinancingAud: 0,
    totalAvailableFundingAud: 18_300_000,
    estimatedQuartersFunding: null,
    isCashFlowPositive: true,
    currency: "AUD",
    unitMultiplier: 1000,
    shortPercent: null,
  },
  {
    stockCode: "MIS",
    companyName: "Missing Quarters Resources Ltd",
    industry: "Class Pend",
    formType: "appendix_5b",
    quarterEndDate: "2026-06-30",
    announcementDate: "2026-07-31",
    announcementHeadline: "Appendix 5B Mining Exploration Entity",
    sourceUrl: "",
    netOperatingCashFlowAud: null,
    cashAndEquivalentsAud: null,
    unusedFinancingAud: null,
    totalAvailableFundingAud: null,
    estimatedQuartersFunding: null,
    isCashFlowPositive: null,
    currency: "AUD",
    unitMultiplier: 1000,
    shortPercent: null,
  },
];

describe("CashRunwayExplorer", () => {
  it("renders rows sorted by shortest runway first, preserving Cash-flow + and missing dashes", () => {
    render(<CashRunwayExplorer rows={ROWS} />);

    const codes = screen
      .getAllByRole("rowheader")
      .map((cell) => within(cell).getByRole("link").textContent);
    expect(codes).toEqual(["ACM", "PFM", "CFP", "MIS"]);

    // Verify badges and currency labels
    expect(screen.getByText("1.4Q")).toBeInTheDocument();
    expect(screen.getByText("2.8Q")).toBeInTheDocument();
    expect(screen.getByText("Cash-flow +")).toBeInTheDocument();
    expect(screen.getByText("US$14.0m")).toBeInTheDocument();
    expect(screen.getByText("6.45%")).toBeInTheDocument();

    // Missing quarters or missing short interest never coerced to 0Q or 0.00%
    expect(screen.queryByText("0.0Q")).not.toBeInTheDocument();
    expect(screen.queryByText("0.00%")).not.toBeInTheDocument();

    // Direct PDF link present for ACM
    expect(
      screen.getByRole("link", { name: /Open ASX Appendix 4C PDF for ACM/i }),
    ).toHaveAttribute(
      "href",
      "https://announcements.asx.com.au/asxpdf/20261029/pdf/acm.pdf",
    );
  });

  it("suppresses ASX industry placeholders via industryLabel", () => {
    const { container } = render(<CashRunwayExplorer rows={ROWS} />);
    expect(container.textContent).toContain("Software & Services");
    expect(container.textContent).toContain("Materials");
    expect(container.textContent).not.toContain("Not Applic");
    expect(container.textContent).not.toContain("Class Pend");
  });

  it("filters by runway tier, form type, minimum short interest, and search", () => {
    render(<CashRunwayExplorer rows={ROWS} />);

    const runwaySelect = screen.getByLabelText("Runway");
    fireEvent.change(runwaySelect, { target: { value: "under_2" } });
    expect(screen.getAllByRole("rowheader")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "ACM" })).toBeInTheDocument();

    fireEvent.change(runwaySelect, { target: { value: "under_4" } });
    expect(screen.getAllByRole("rowheader")).toHaveLength(2);

    fireEvent.change(runwaySelect, { target: { value: "cf_positive" } });
    expect(screen.getAllByRole("rowheader")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "CFP" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getAllByRole("rowheader")).toHaveLength(4);

    fireEvent.change(screen.getByLabelText("Form"), {
      target: { value: "appendix_5b" },
    });
    expect(screen.getAllByRole("rowheader")).toHaveLength(2);

    fireEvent.change(screen.getByLabelText("Min short %"), {
      target: { value: "2" },
    });
    expect(screen.getAllByRole("rowheader")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "PFM" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    fireEvent.change(screen.getByLabelText("Search stock or company"), {
      target: { value: "Pilbara" },
    });
    expect(screen.getAllByRole("rowheader")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "PFM" })).toBeInTheDocument();
  });

  it("builds a CSV with source attribution, scrubbed placeholders, and accurate N/A vs missing cells", () => {
    const csv = buildCashRunwayCsv(ROWS);
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe(`# ${CASH_RUNWAY_CSV_SOURCE}`);
    expect(lines[1]).toContain(
      "Stock Code,Company Name,Industry,Form Type,Quarter End Date,Announcement Date,Est. Quarters Funding",
    );
    expect(lines[2]).toContain("ACM,Acme Cloud Software Limited,Software & Services,Appendix 4C");
    expect(lines[2]).toContain(",1.4,No,AUD,5950000,'-4250000,");
    expect(lines[3]).toContain("PFM,Pilbara Frontier Minerals Ltd,Materials,Appendix 5B");
    expect(lines[3]).toContain(",2.8,No,USD,14000000,'-1800000,");
    expect(lines[4]).toContain("CFP,Cash Flow Positive Tech Ltd,,Appendix 4C");
    expect(lines[4]).toContain(",N/A (Cash-flow positive),Yes,AUD,18300000,2450000,");
    expect(lines[5]).toContain("MIS,Missing Quarters Resources Ltd,,Appendix 5B");
    expect(csv).not.toContain("Not Applic");
    expect(csv).not.toContain("Class Pend");
  });

  it("says that the reports did not load, not that none were read yet", () => {
    render(<CashRunwayExplorer rows={[]} failed />);
    expect(screen.getByRole("status")).toHaveTextContent("The cash flow reports did not load");
    expect(screen.queryByText(/extraction is pending/i)).toBeNull();
  });

  it("renders a clean empty state when no filings have been extracted yet", () => {
    render(<CashRunwayExplorer rows={[]} />);
    expect(
      screen.getByText(/First Appendix 4C & 5B extraction is pending/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Open ASX Short Screener/i })).toHaveAttribute(
      "href",
      "/screener",
    );
  });
});
