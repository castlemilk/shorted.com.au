import { fireEvent, render, screen, within } from "@testing-library/react";

import {
  buildGrossShortFlowCsv,
  GROSS_SHORT_FLOW_CSV_HEADER,
  GrossShortFlowExplorer,
} from "../gross-short-flow-explorer";
import type { GrossShortSaleItem } from "~/server/gross-short-sales";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({
    children,
    href,
    prefetch: _prefetch,
    ...rest
  }: {
    children: React.ReactNode;
    href: string;
    prefetch?: boolean;
    "aria-label"?: string;
    className?: string;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const ROWS: GrossShortSaleItem[] = [
  {
    reportDate: "2026-12-16",
    stockCode: "PLS",
    companyName: "Pilbara Minerals Limited",
    industry: "Materials",
    productClass: "ORDINARY",
    grossShortSales: 12_500_000,
    issuedCapital: 3_009_720_962,
    grossShortPct: 1.15,
    asicNetShortPct: 14.25,
    asicReportDate: "2026-12-11",
    source: "asx-gross-short-sales",
  },
  {
    reportDate: "2026-12-16",
    stockCode: "BHP",
    companyName: "BHP Group Limited",
    industry: "Materials",
    productClass: "ORDINARY",
    grossShortSales: 25_000_000,
    issuedCapital: 5_071_530_817,
    grossShortPct: 0.49,
    asicNetShortPct: 0,
    asicReportDate: "2026-12-11",
    source: "asx-gross-short-sales",
  },
  {
    reportDate: "2026-12-16",
    stockCode: "ZIP",
    companyName: "Zip Co Limited",
    industry: "Financials",
    productClass: "ORDINARY",
    grossShortSales: 4_200_000,
    issuedCapital: 1_300_000_000,
    grossShortPct: 0.32,
    asicNetShortPct: null,
    asicReportDate: null,
    source: "asx-gross-short-sales",
  },
  {
    reportDate: "2026-12-16",
    stockCode: "VGS",
    companyName: "Vanguard MSCI Index International Shares ETF",
    industry: "Not Applic",
    productClass: "UNITS",
    grossShortSales: 15_000,
    issuedCapital: null,
    grossShortPct: null,
    asicNetShortPct: null,
    asicReportDate: null,
    source: "asx-gross-short-sales",
  },
];

describe("GrossShortFlowExplorer", () => {
  it("sorts by T+1 gross short % descending by default with null values last", () => {
    render(<GrossShortFlowExplorer rows={ROWS} reportDate="2026-12-16" />);

    const codes = screen
      .getAllByRole("rowheader")
      .map((cell) => within(cell).getAllByRole("link")[0]?.textContent);
    expect(codes).toEqual(["PLS", "BHP", "ZIP", "VGS"]);
    expect(screen.getByRole("status")).toHaveTextContent(
      /Showing 4 of 4 securities for ASX trading date 2026-12-16/i,
    );
  });

  it("preserves null vs 0 fidelity: missing ASIC net short and gross % render —, never 0.00%", () => {
    render(<GrossShortFlowExplorer rows={ROWS} reportDate="2026-12-16" />);

    const bodyRows = screen.getAllByRole("row").slice(1);
    const bhpRow = bodyRows[1]!;
    const zipRow = bodyRows[2]!;
    const vgsRow = bodyRows[3]!;

    // BHP has an explicit 0 ASIC net short % -> renders 0.00%
    const bhpCells = within(bhpRow).getAllByRole("cell");
    expect(bhpCells[3]).toHaveTextContent("0.00%");

    // ZIP has null ASIC net short % -> renders — (not 0.00%)
    const zipCells = within(zipRow).getAllByRole("cell");
    expect(zipCells[2]).toHaveTextContent("0.32%");
    expect(zipCells[3]).toHaveTextContent("—");
    expect(zipCells[3]).not.toHaveTextContent("0.00%");

    // VGS has null grossShortPct and null asicNetShortPct -> both render —
    const vgsCells = within(vgsRow).getAllByRole("cell");
    expect(vgsCells[2]).toHaveTextContent("—");
    expect(vgsCells[3]).toHaveTextContent("—");
    expect(vgsRow).not.toHaveTextContent("0.00%");
  });

  it("suppresses ASX industry placeholders like 'Not Applic' via industryLabel", () => {
    const { container } = render(
      <GrossShortFlowExplorer rows={ROWS} reportDate="2026-12-16" />,
    );

    expect(container.textContent).not.toMatch(/Not Applic/i);
    const industrySelect = screen.getByLabelText("Industry");
    const optionTexts = within(industrySelect)
      .getAllByRole("option")
      .map((o) => o.textContent);
    expect(optionTexts).toEqual(["All industries", "Financials", "Materials"]);
  });

  it("links each stock to /shorts/[code] and /chart/[code]", () => {
    render(<GrossShortFlowExplorer rows={ROWS} reportDate="2026-12-16" />);

    expect(screen.getByRole("link", { name: "PLS" })).toHaveAttribute(
      "href",
      "/shorts/PLS",
    );
    expect(
      screen.getByRole("link", { name: "Open PLS chart" }),
    ).toHaveAttribute("href", "/chart/PLS");
  });

  it("filters by search, industry, and minimum T+1 gross %, and clears filters", () => {
    render(<GrossShortFlowExplorer rows={ROWS} reportDate="2026-12-16" />);

    fireEvent.change(screen.getByLabelText("Industry"), {
      target: { value: "Materials" },
    });
    expect(screen.getAllByRole("rowheader")).toHaveLength(2);

    fireEvent.change(screen.getByLabelText("Minimum T+1 gross %"), {
      target: { value: "1" },
    });
    expect(screen.getAllByRole("rowheader")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "PLS" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getAllByRole("rowheader")).toHaveLength(4);

    fireEvent.change(screen.getByLabelText("Search stock or company"), {
      target: { value: "Zip Co" },
    });
    expect(screen.getAllByRole("rowheader")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "ZIP" })).toBeInTheDocument();
  });

  it("sorts by gross short shares, ASIC T+4 net short %, and stock code", () => {
    render(<GrossShortFlowExplorer rows={ROWS} reportDate="2026-12-16" />);
    const sortSelect = screen.getByLabelText("Sort by");

    fireEvent.change(sortSelect, { target: { value: "gross_short_sales" } });
    let codes = screen
      .getAllByRole("rowheader")
      .map((cell) => within(cell).getAllByRole("link")[0]?.textContent);
    expect(codes).toEqual(["BHP", "PLS", "ZIP", "VGS"]);

    fireEvent.change(sortSelect, { target: { value: "asic_net_short_pct" } });
    codes = screen
      .getAllByRole("rowheader")
      .map((cell) => within(cell).getAllByRole("link")[0]?.textContent);
    // PLS (14.25), BHP (0.00), then null ASIC rows tie-broken by grossShortPct desc (ZIP, VGS)
    expect(codes).toEqual(["PLS", "BHP", "ZIP", "VGS"]);

    fireEvent.change(sortSelect, { target: { value: "stock_code" } });
    codes = screen
      .getAllByRole("rowheader")
      .map((cell) => within(cell).getAllByRole("link")[0]?.textContent);
    expect(codes).toEqual(["BHP", "PLS", "VGS", "ZIP"]);
  });

  it("exports CSV with methodology header, blank cells for nulls, and stripped industry placeholders", () => {
    const csv = buildGrossShortFlowCsv(ROWS);
    const lines = csv.trim().split("\n");

    expect(lines[0]).toBe(`# ${GROSS_SHORT_FLOW_CSV_HEADER}`);
    expect(lines[1]).toBe(
      "Report Date (ASX T+1),Stock Code,Company Name,Product Class,Industry,T+1 Gross Short Sales (Shares),Issued Capital (Shares),T+1 Gross % of Issued,ASIC T+4 Net Short %,ASIC Report Date",
    );
    expect(lines[2]).toBe(
      "2026-12-16,PLS,Pilbara Minerals Limited,ORDINARY,Materials,12500000,3009720962,1.15,14.25,2026-12-11",
    );
    // VGS: "Not Applic" suppressed to "", null issued/grossPct/asicNetPct serialized as ""
    expect(lines[5]).toBe(
      "2026-12-16,VGS,Vanguard MSCI Index International Shares ETF,UNITS,,15000,,,,",
    );
    expect(csv).not.toMatch(/Not Applic/i);
  });

  it("renders a Coming Soon waitlist form and submits to /api/waitlist", async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ ok: true, feature: "t1-short-flow" }),
    });
    const prevFetch = global.fetch;
    global.fetch = fetchMock as unknown as typeof fetch;

    try {
      render(<GrossShortFlowExplorer rows={[]} reportDate={null} />);

      expect(
        screen.getByText(/Join the ASX T\+1 Daily Gross Short Sales waitlist/i),
      ).toBeInTheDocument();

      fireEvent.change(screen.getByPlaceholderText(/you@domain\.com/i), {
        target: { value: "trader@example.com" },
      });
      fireEvent.click(screen.getByRole("button", { name: /Join Waitlist/i }));

      expect(
        await screen.findByText(/You’re on the T\+1 Short-Flow waitlist/i),
      ).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/waitlist",
        expect.objectContaining({ method: "POST" }),
      );
      expect(
        screen.getByRole("link", { name: /support@shorted\.com\.au/i }),
      ).toHaveAttribute(
        "href",
        "mailto:support@shorted.com.au?subject=Feature%20request%3A%20ASX%20T%2B1%20Daily%20Gross%20Short%20Sales",
      );
      expect(
        screen.getByRole("link", { name: /Weekly Portfolio Digest/i }),
      ).toHaveAttribute("href", "/portfolio");
      expect(
        screen.getByRole("link", { name: /Set Short Interest Alert/i }),
      ).toHaveAttribute(
        "href",
        "/alerts?condition=short-interest-rises&threshold=1",
      );
    } finally {
      global.fetch = prevFetch;
    }
  });
});
