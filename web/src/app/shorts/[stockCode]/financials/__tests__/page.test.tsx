/// <reference types="jest" />
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";

const mockGetStockOrNotFound = jest.fn();
const mockGetStockFundamentals = jest.fn();
// The company-details reads the filings list depends on. Nothing on this page
// calls them (the real FinancialReportsSection, mocked below, does, once React
// renders it); they are mocked so a test can make them never settle.
const mockGetEnrichedCompanyMetadata = jest.fn();
const mockGetStockDetails = jest.fn();
const mockMetadata = jest.fn().mockResolvedValue({ title: "t" });
const mockBreadcrumbs = jest.fn();
jest.mock("next/navigation", () => ({ notFound: () => { throw new Error("NEXT_NOT_FOUND"); } }));
// next/dynamic hands back an island. One stand-in per module the loader names,
// so the order test below can tell the dividends from the tax card.
jest.mock("next/dynamic", () => (loader: () => unknown) => {
  const id = String(loader).includes("company-tax-card") ? "tax-card" : "dividends";
  const Island = () => <div data-testid={id} />;
  return Island;
});
jest.mock("~/app/actions/getStock", () => ({ getStockOrNotFound: (...a: unknown[]) => mockGetStockOrNotFound(...a) }));
jest.mock("~/app/actions/getStockFundamentals", () => ({ getStockFundamentals: (...a: unknown[]) => mockGetStockFundamentals(...a) }));
jest.mock("~/app/actions/company-metadata", () => ({ getEnrichedCompanyMetadata: (...a: unknown[]) => mockGetEnrichedCompanyMetadata(...a) }));
jest.mock("~/app/actions/getStockDetails", () => ({ getStockDetails: (...a: unknown[]) => mockGetStockDetails(...a) }));
jest.mock("~/@/lib/seo/stock-tab-metadata", () => ({ stockTabMetadata: (...a: unknown[]) => mockMetadata(...a) }));
jest.mock("~/@/components/seo/breadcrumbs", () => ({
  BreadcrumbStructuredData: (props: unknown) => {
    mockBreadcrumbs(props);
    return null;
  },
}));
// The registry is the one source of a tab's label (the visible breadcrumb reads
// it too): spy on it and keep the real implementation.
jest.mock("~/@/lib/stocks/stock-tabs", () => {
  const actual = jest.requireActual<typeof import("~/@/lib/stocks/stock-tabs")>("~/@/lib/stocks/stock-tabs");
  return { ...actual, stockTabLabel: jest.fn(actual.stockTabLabel) };
});
jest.mock("~/@/components/stocks/financials-tab", () => ({
  FinancialsTab: ({ stockCode, fundamentals, reports, taxCard, filingsNote }: { stockCode: string; fundamentals: unknown; reports: React.ReactNode; taxCard: React.ReactNode; filingsNote: React.ReactNode }) => (
    <div data-testid="financials-tab" data-code={stockCode} data-has-fundamentals={fundamentals ? "yes" : "no"}>
      {filingsNote}{reports}{taxCard}
    </div>
  ),
}));
jest.mock("~/@/components/company/financial-reports-section", () => ({
  FinancialReportsSection: ({ stockCode, sourceDocumentUrl }: { stockCode: string; sourceDocumentUrl: string }) => (
    <div data-testid="reports-section" data-code={stockCode} data-source-document-url={sourceDocumentUrl} />
  ),
  FilingsListedNote: ({ stockCode }: { stockCode: string }) => <span data-testid="filings-note" data-code={stockCode} />,
}));

import Page, { generateMetadata, generateStaticParams, revalidate, dynamicParams } from "../page";
import { NotFoundError } from "~/app/actions/withRetry";
import { period, wesLike } from "~/@/components/stocks/__tests__/fixtures";
import { stockTabLabel } from "~/@/lib/stocks/stock-tabs";

const stock = { name: "BHP GROUP LIMITED", industry: "Materials", percentageShorted: 1.58 };

describe("/shorts/[stockCode]/financials", () => {
  beforeEach(() => {
    mockGetStockOrNotFound.mockReset();
    mockGetStockOrNotFound.mockResolvedValue(stock);
    mockGetStockFundamentals.mockReset();
    mockGetStockFundamentals.mockResolvedValue(null);
    mockGetEnrichedCompanyMetadata.mockReset();
    mockGetEnrichedCompanyMetadata.mockResolvedValue(null);
    mockGetStockDetails.mockReset();
    mockGetStockDetails.mockResolvedValue(undefined);
    mockMetadata.mockClear();
    mockBreadcrumbs.mockClear();
    (stockTabLabel as jest.Mock).mockClear();
  });

  it("is on-demand ISR", () => {
    expect(revalidate).toBe(86400);
    expect(dynamicParams).toBe(true);
    expect(generateStaticParams()).toEqual([]);
  });

  it("builds its metadata through the shared builder with the tab's title", async () => {
    await generateMetadata({ params: Promise.resolve({ stockCode: "bhp" }) });
    const input = mockMetadata.mock.calls[0]![0] as { code: string; tab: string; title: (c: string) => string };
    expect(input.code).toBe("BHP");
    expect(input.tab).toBe("financials");
    expect(mockGetStockFundamentals).not.toHaveBeenCalled();
    expect(input.title("BHP Group")).toBe("BHP Financials: Results, Ratios & Statements | BHP Group");
    // stockTabTitle's 60-character budget: a name that does not fit, or the
    // code standing in for one, is left to the description.
    expect(input.title("Commonwealth Bank of Australia")).toBe("BHP Financials: Results, Ratios & Statements");
    expect(input.title("BHP")).toBe("BHP Financials: Results, Ratios & Statements");
  });

  it("uses one filing-backed heading for enabled metadata and the visible answer", async () => {
    const previous = process.env.SHORTED_FINANCIALS_PILOT_CODES;
    try {
      process.env.SHORTED_FINANCIALS_PILOT_CODES = "BHP";
      mockGetStockFundamentals.mockResolvedValue({
        ...wesLike(),
        stockCode: "BHP",
        periods: [period({
          periodType: "half", periodEnd: "2025-12-31", fiscalYear: 2026,
          revenue: 1234, netIncome: -45, source: "asx-filing-extraction",
          sourceDocumentUrl: "https://example.test/report.pdf",
        })],
      });
      const params = Promise.resolve({ stockCode: "bhp" });
      await generateMetadata({ params });
      const input = mockMetadata.mock.calls[0]![0] as { title: (name: string) => string };
      const title = input.title("BHP Group");
      expect(title).toBe("BHP Group (BHP) HY26 results – revenue and loss");
      render(await Page({ params }));
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(title);
      expect(screen.getByRole("heading", { level: 1 })).not.toHaveClass("sr-only");
      expect(mockGetStockFundamentals).toHaveBeenCalledWith("BHP");
    } finally {
      if (previous === undefined) delete process.env.SHORTED_FINANCIALS_PILOT_CODES;
      else process.env.SHORTED_FINANCIALS_PILOT_CODES = previous;
    }
  });

  it("renders the filings and the tax card even without fundamentals, dividends before tax", async () => {
    mockGetStockFundamentals.mockRejectedValue(new Error("older API"));
    const { container } = render(await Page({ params: Promise.resolve({ stockCode: "bhp" }) }));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("BHP Group (BHP) financials");
    expect(screen.getByTestId("financials-tab")).toHaveAttribute("data-has-fundamentals", "no");
    expect(screen.getByTestId("reports-section")).toHaveAttribute("data-code", "BHP");
    expect(screen.getByTestId("reports-section")).toHaveAttribute("data-source-document-url", "");
    expect(screen.getByTestId("filings-note")).toHaveAttribute("data-code", "BHP");
    const order = Array.from(container.querySelectorAll("[data-testid]")).map((n) => n.getAttribute("data-testid"));
    // Both must be present: indexOf is -1 for a missing one, and -1 sorts before anything.
    expect(order).toContain("dividends");
    expect(order).toContain("tax-card");
    expect(order.indexOf("dividends")).toBeLessThan(order.indexOf("tax-card"));
    expect(screen.getByRole("region", { name: "Dividends" })).toContainElement(screen.getByTestId("dividends"));
  });

  it("keeps the outline from jumping h1 to h3, and puts no wrapper heading over the dividends island", async () => {
    render(await Page({ params: Promise.resolve({ stockCode: "bhp" }) }));
    // Every card prints its title through CardTitle, an h3, and the first card
    // follows the h1 directly. The one h2 is sr-only and names the group of
    // cards, so no card's title is said twice; DividendHistory prints
    // "Dividends" itself, so there is no h2 "Dividends" over it either.
    const headings = screen.getAllByRole("heading");
    expect(headings.map((h) => [h.tagName, h.textContent])).toEqual([
      ["H1", "BHP Group (BHP) financials"],
      ["H2", "Results, ratios and statements"],
    ]);
    expect(headings[1]).toHaveClass("sr-only");
    // It leads the tab's cards rather than following them.
    expect(
      headings[1]!.compareDocumentPosition(screen.getByTestId("financials-tab")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("passes the latest result's source filing url through when fundamentals hold one", async () => {
    // latestResultSourceDocument reads the PERIOD the Latest result is drawn
    // from (source_document_url), so the fixture needs a flow period with a
    // headline figure for latestResultPeriod to select.
    mockGetStockFundamentals.mockResolvedValue({
      ...wesLike(),
      stockCode: "BHP",
      periods: [
        period({
          periodType: "annual",
          periodEnd: "2026-06-30",
          fiscalYear: 2026,
          revenue: 51_300_000_000,
          source: "asx-filing-extraction",
          sourceDocumentUrl: "https://example.test/fy26.pdf",
          sourceDocumentDate: "2026-08-19",
        }),
      ],
    });
    render(await Page({ params: Promise.resolve({ stockCode: "BHP" }) }));
    expect(screen.getByTestId("financials-tab")).toHaveAttribute("data-has-fundamentals", "yes");
    expect(screen.getByTestId("reports-section")).toHaveAttribute("data-source-document-url", "https://example.test/fy26.pdf");
  });

  it("takes no url from the latest filing summary, only from the latest result's own period", async () => {
    mockGetStockFundamentals.mockResolvedValue({
      ...wesLike(),
      stockCode: "BHP",
      periods: [period({ periodType: "annual", periodEnd: "2026-06-30", fiscalYear: 2026, revenue: 51_300_000_000 })],
      latestFiling: {
        reportUrl: "https://example.test/other.pdf",
        reportTitle: "FY26 results",
        reportDate: "2026-08-19",
        periodEnd: "2026-06-30",
        periodType: "annual",
        digest: "",
        digestConfidence: 0.9,
      },
    });
    render(await Page({ params: Promise.resolve({ stockCode: "BHP" }) }));
    expect(screen.getByTestId("reports-section")).toHaveAttribute("data-source-document-url", "");
  });

  // Moved from the Overview's old-api test, where it had become vacuous: the
  // Overview no longer reads the company details at all (the filings are this
  // tab's). getStockDetails retries three times with backoff and has no request
  // timeout, so a slow read must cost this tab's filings list, never its first
  // byte. FinancialReportsSection and FilingsListedNote are async server
  // components that React renders under their own Suspense, so the page only
  // creates their elements; a page that awaited either read itself would stall
  // here and lose to the timer.
  it("returns the page without waiting on the company details read", async () => {
    mockGetEnrichedCompanyMetadata.mockImplementation(() => new Promise(() => undefined));
    mockGetStockDetails.mockImplementation(() => new Promise(() => undefined));

    let timer: ReturnType<typeof setTimeout> | undefined;
    const stalled = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("the page awaited the company details read")), 2000);
    });
    try {
      const element = await Promise.race([Page({ params: Promise.resolve({ stockCode: "BHP" }) }), stalled]);
      expect(element).toBeTruthy();
    } finally {
      clearTimeout(timer);
    }
  });

  it("emits breadcrumb structured data with the tab as the last item, labelled by the tab registry", async () => {
    render(await Page({ params: Promise.resolve({ stockCode: "bhp" }) }));
    expect(stockTabLabel).toHaveBeenCalledWith("financials");
    expect(mockBreadcrumbs).toHaveBeenCalledWith({
      items: [
        { label: "Stocks", href: "/stocks" },
        { label: "BHP", href: "/shorts/BHP" },
        { label: "Financials", href: "/shorts/BHP/financials" },
      ],
    });
  });

  it("404s a malformed code before any fetch", async () => {
    await expect(Page({ params: Promise.resolve({ stockCode: "not-a-code" }) })).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mockGetStockOrNotFound).not.toHaveBeenCalled();
    expect(mockGetStockFundamentals).not.toHaveBeenCalled();
  });

  it("404s a code the API does not know", async () => {
    mockGetStockOrNotFound.mockRejectedValue(new NotFoundError("ZZZZ"));
    await expect(Page({ params: Promise.resolve({ stockCode: "ZZZZ" }) })).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("fails the ISR render on a transient read instead of caching a degraded page", async () => {
    mockGetStockOrNotFound.mockResolvedValue(undefined);
    await expect(Page({ params: Promise.resolve({ stockCode: "BHP" }) })).rejects.toThrow(/transiently unavailable/);
  });
});
