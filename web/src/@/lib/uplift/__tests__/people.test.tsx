/// <reference types="jest" />
import "@testing-library/jest-dom";
import { readFileSync, readdirSync, statSync } from "fs";
import { join, resolve } from "path";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { DirectorTrades } from "~/@/components/uplift/people/director-trades";
import { PartyIndustry } from "~/@/components/uplift/people/party-industry";
import { normalizeDirectorTrades } from "~/@/lib/ownership/director-holder-events";

const SRC = resolve(__dirname, "../../../..");
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
/** A file's words, without its comments and imports. */
const text = (path: string) =>
  readFileSync(path, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/^(import|export) [^;]*? from "[^"]+";$/gms, "");

/** The rules the current pages' own tests hold (politicians/editorial-copy, ownership/no-em-dash), for the uplift's. */
describe("what the redrawn pages say about people", () => {
  const politics = files(join(SRC, "app/uplift/(pages)/politicians"));
  const ownership = files(join(SRC, "app/uplift/(pages)/ownership"));

  it("accuses no member of parliament and puts no amount on a holding", () => {
    expect(politics.length).toBeGreaterThan(6);
    for (const path of politics) {
      expect(text(path)).not.toMatch(
        /\b(bribed?|bought influence|rigged|corrupt\w*|rorted|kickback|profit(?:ed|ing|s)?|insider|cash for|bet against|portfolio size|worth|valued at \$|portfolio value)\b/i,
      );
    }
  });

  it("cites the register and says how to report an error on every politicians page", () => {
    for (const path of politics.filter((file) => file.endsWith("page.tsx"))) {
      expect(text(path)).toMatch(/<SourceLine|<ReportErrorLink/);
    }
  });

  it("calls a fall in a stake a fall, and voting power what the notice calls it", () => {
    expect(ownership.length).toBeGreaterThan(20);
    for (const path of ownership) {
      expect(text(path)).not.toMatch(/\u2014|of the voting power|'s voting power|index ETF/);
    }
  });
});

describe("PartyIndustry", () => {
  const cells = [
    { partyAb: "ALP", industry: "Banks", people: 12, companies: 4 },
    { partyAb: "ALP", industry: "Not Applic", people: 90, companies: 9 },
  ];
  const draw = () =>
    render(
      <PartyIndustry
        cells={cells}
        industries={[
          { industry: "Banks", people: 12, companies: 6 },
          { industry: "Not Applic", people: 90, companies: 9 },
        ]}
        parties={[
          { partyAb: "ALP", people: 71 },
          { partyAb: "", people: 2 },
        ]}
        industriesOmitted={1}
      />,
    );

  it("leaves out the ASX's placeholder, and keeps it from setting the scale", () => {
    draw();
    expect(screen.getAllByRole("rowheader").map((cell) => cell.textContent)).toEqual(["Banks"]);
    expect(screen.getByText("12").dataset.step).toBe("5");
  });

  it("gives a cell nobody is in no step, and reads it as zero", () => {
    draw();
    expect(screen.getByText("0").parentElement?.dataset.step).toBe("-1");
    expect(screen.getByRole("columnheader", { name: /Not recorded/ })).toBeInTheDocument();
  });

  it("shows the same counts as a table, with the companies in each industry", () => {
    draw();
    fireEvent.click(screen.getByRole("radio", { name: "Table" }));
    const [row] = screen.getAllByRole("row").slice(1);
    expect(within(row!).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(["12", "–", "6"]);
  });
});

describe("DirectorTrades", () => {
  const events = normalizeDirectorTrades([
    { id: "1", stockCode: "WTC", directorName: "Director One", tradeType: "buy", sharesTraded: 1000, pricePerShare: 5, totalValue: 5000, tradeDate: "2026-12-01", announcementUrl: "https://announcements.asx.com.au/1" },
    { id: "2", stockCode: "WTC", directorName: "Director Two", tradeType: "sell", sharesTraded: 40, pricePerShare: 0, totalValue: 0, tradeDate: "2026-11-01", announcementUrl: "javascript:alert(1)" },
  ]).map((event) => ({ ...event, actorHref: null }));

  it("totals what is shown, and says when a notice gave no amount", () => {
    render(<DirectorTrades stockCode="wtc" events={events} />);
    expect(screen.getByText("$5,000", { selector: ".sh-fig-value" })).toBeInTheDocument();
    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.getByText(/1 of 2 shown disclosure omits AUD consideration/)).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Action" }), { target: { value: "buy" } });
    expect(screen.getAllByRole("rowheader")).toHaveLength(1);
    expect(screen.getByText("of 2")).toBeInTheDocument();
  });

  it("links a notice only at an http address", () => {
    render(<DirectorTrades stockCode="WTC" events={events} />);
    expect(screen.getAllByRole("link", { name: /^View filing/ })).toHaveLength(1);
  });
});
