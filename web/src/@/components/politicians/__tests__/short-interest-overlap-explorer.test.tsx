import { fireEvent, render, screen, within } from "@testing-library/react";

import {
  buildShortInterestOverlapCsv,
  SHORT_INTEREST_CSV_CAVEAT,
  ShortInterestOverlapExplorer,
  type ShortInterestOverlapRow,
} from "../short-interest-overlap-explorer";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ children, href }: { children: React.ReactNode; href: string }) => (
    <a href={href}>{children}</a>
  ),
}));

const ROWS: ShortInterestOverlapRow[] = [
  {
    stockCode: "PLS",
    companyName: "Pilbara Minerals Limited",
    industry: "Materials",
    shortPercent: 14.25,
    politicianCount: 2,
    partyCounts: [
      { partyAb: "ALP", party: "Australian Labor Party", politicianCount: 1 },
      { partyAb: "LP", party: "Liberal Party", politicianCount: 1 },
    ],
    members: [
      { slug: "alex-member", displayName: "Alex Member", partyAb: "ALP" },
      { slug: "blair-senator", displayName: "Blair Senator", partyAb: "LP" },
    ],
  },
  {
    stockCode: "BHP",
    companyName: "BHP Group Limited",
    industry: "Materials",
    shortPercent: 3.1,
    politicianCount: 9,
    partyCounts: [
      { partyAb: "LP", party: "Liberal Party", politicianCount: 9 },
    ],
    members: [
      { slug: "casey-mp", displayName: "Casey MP", partyAb: "LP" },
    ],
  },
  {
    stockCode: "ZIP",
    companyName: "Zip Co Limited",
    industry: "Financials",
    shortPercent: 7.5,
    politicianCount: 4,
    partyCounts: [
      { partyAb: "GRN", party: "Australian Greens", politicianCount: 4 },
    ],
    members: [
      { slug: "drew-green", displayName: "Drew Green", partyAb: "GRN" },
    ],
  },
];

describe("ShortInterestOverlapExplorer", () => {
  it("renders all rows sorted by short interest descending by default", () => {
    render(<ShortInterestOverlapExplorer rows={ROWS} />);

    const codes = screen
      .getAllByRole("rowheader")
      .map((cell) => within(cell).getAllByRole("link")[0]?.textContent);
    expect(codes).toEqual(["PLS", "ZIP", "BHP"]);
    expect(screen.getByRole("status")).toHaveTextContent(/Showing 3 of 3 companies/i);
  });

  it("filters by search (stock code, company name, or declaring member name)", () => {
    render(<ShortInterestOverlapExplorer rows={ROWS} />);
    const input = screen.getByLabelText("Search company or member");

    // Member-name search auto-expands the matching row so the member link is visible.
    fireEvent.change(input, { target: { value: "Blair Senator" } });
    expect(screen.getAllByRole("rowheader")).toHaveLength(1);
    expect(screen.getByRole("link", { name: /Blair Senator/i })).toHaveAttribute(
      "href",
      "/politicians/blair-senator",
    );

    // Company-name search
    fireEvent.change(input, { target: { value: "Zip Co" } });
    expect(screen.getAllByRole("rowheader")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "ZIP" })).toHaveAttribute("href", "/shorts/ZIP");
  });

  it("filters by industry and minimum short interest %, and clears cleanly", () => {
    render(<ShortInterestOverlapExplorer rows={ROWS} />);

    fireEvent.change(screen.getByLabelText("Industry"), { target: { value: "Materials" } });
    expect(screen.getAllByRole("rowheader")).toHaveLength(2);

    fireEvent.change(screen.getByLabelText("Minimum short %"), { target: { value: "10" } });
    expect(screen.getAllByRole("rowheader")).toHaveLength(1);
    expect(screen.getByRole("link", { name: "PLS" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear filters" }));
    expect(screen.getAllByRole("rowheader")).toHaveLength(3);
  });

  it("sorts by member count or stock code", () => {
    render(<ShortInterestOverlapExplorer rows={ROWS} />);
    const sortSelect = screen.getByLabelText("Sort by");

    fireEvent.change(sortSelect, { target: { value: "member_count" } });
    let codes = screen
      .getAllByRole("rowheader")
      .map((cell) => within(cell).getAllByRole("link")[0]?.textContent);
    expect(codes).toEqual(["BHP", "ZIP", "PLS"]);

    fireEvent.change(sortSelect, { target: { value: "stock_code" } });
    codes = screen
      .getAllByRole("rowheader")
      .map((cell) => within(cell).getAllByRole("link")[0]?.textContent);
    expect(codes).toEqual(["BHP", "PLS", "ZIP"]);
  });

  it("expands a row to display declaring members, stock link, and register changes link", () => {
    render(<ShortInterestOverlapExplorer rows={ROWS} />);

    const expandBtn = screen.getByRole("button", {
      name: /Expand declaring members for PLS/i,
    });
    expect(expandBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(expandBtn);
    expect(expandBtn).toHaveAttribute("aria-expanded", "true");

    expect(screen.getByRole("link", { name: /Alex Member/i })).toHaveAttribute(
      "href",
      "/politicians/alex-member",
    );
    expect(screen.getByRole("link", { name: /Blair Senator/i })).toHaveAttribute(
      "href",
      "/politicians/blair-senator",
    );
    expect(
      screen.getByRole("link", { name: /View PLS short interest & declarations/i }),
    ).toHaveAttribute("href", "/shorts/PLS");
    expect(
      screen.getByRole("link", { name: /Recent register additions & removals for PLS/i }),
    ).toHaveAttribute("href", "/politicians/changes?stock=PLS");
  });

  it("builds a CSV with the mandatory two-separate-facts caveat and member attribution", () => {
    const csv = buildShortInterestOverlapCsv(ROWS.slice(0, 1));
    const lines = csv.trim().split("\n");
    expect(lines[0]).toBe(`# ${SHORT_INTEREST_CSV_CAVEAT}`);
    expect(lines[1]).toContain("Stock Code,Company Name,Industry,Company Short Interest (%),Members Declaring,Declaring Members,Disclosure Caveat");
    expect(lines[2]).toContain("PLS,Pilbara Minerals Limited,Materials,14.25,2");
    expect(lines[2]).toContain("Alex Member (ALP); Blair Senator (LP)");
    expect(lines[2]).toContain(SHORT_INTEREST_CSV_CAVEAT);
    expect(csv).not.toMatch(/\b(trade|traded|trading|bought|sold|profit|worth)\b/i);
  });

  it("never renders banned trading or valuation language in explorer UI", () => {
    const { container } = render(<ShortInterestOverlapExplorer rows={ROWS} />);
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/\b(trade|traded|trading|bought|sold|profit|worth|portfolio size)\b/i);
  });
});
