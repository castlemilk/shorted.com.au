import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Company } from "~/@/lib/uplift/explore";
import { toHomeRow, toHomeStock, type HomeRow } from "~/@/lib/uplift/home-shorts";
import { Explorer } from "../explore/explorer";
import { Field } from "../explore/field";
import { Lines } from "../explore/lines";
import { Treemap, TreemapKey } from "../explore/treemap";

const mockLoad = jest.fn();
jest.mock("../home/load-rows", () => ({ loadRows: (...args: unknown[]) => mockLoad(...args) as unknown }));
jest.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "unauthenticated" }) }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("~/@/lib/utils", () => jest.requireActual<object>("~/@/lib/utils"));
// Each view comes with its own code. Here they are all at hand, in the order that the explorer asks for them.
const mockViews: unknown[] = [];
jest.mock("next/dynamic", () => (load: () => Promise<unknown>) => {
  const which = /treemap/.test(String(load)) ? (/TreemapKey/.test(String(load)) ? 1 : 0) : /field/.test(String(load)) ? 2 : 3;
  return function View(props: object) {
    const Component = mockViews[which] as React.ComponentType<object>;
    return Component ? <Component {...props} /> : null;
  };
});
mockViews.push(Treemap, TreemapKey, Field, Lines);

const NAMES = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliet", "Kilo", "Lima", "Mike"];
/** Shorter and shorter, and each with a bigger rise than the one above it, but for the last, which fell. */
const rows: HomeRow[] = NAMES.map((name, i) => {
  const pct = 20 - i;
  const was = name === "Mike" ? pct + 3 : pct - 1 - i / 10;
  return toHomeRow(
    {
      productCode: name.slice(0, 3).toUpperCase(),
      name,
      latestShortPosition: pct,
      points: [
        { timestamp: "2026-10-01T00:00:00Z", shortPosition: was },
        { timestamp: "2026-11-10T00:00:00Z", shortPosition: pct + 1 },
        { timestamp: "2026-12-18T00:00:00Z", shortPosition: pct },
      ],
    },
    i + 1,
  );
});
const sectorAt = (i: number): Company["sector"] => (i % 2 ? "lithium" : "uranium");
const initial = rows.map((row, i): Company => ({ ...(i < 10 ? row : toHomeStock(row)), sector: sectorAt(i) }));
const props = {
  initial,
  headline: "Short sellers are crowded into uranium.",
  named: ["ALP"],
  facts: { ALP: { days: 13.2, dollars: 2.14e9, price: 5.4 }, BRA: { dollars: 3.4e8 } },
  leaveOut: ["2026-12-08"],
  reported: 781,
  asOf: "2026-12-18",
};
const names = () => [...document.querySelectorAll(".sh-ex-ladder li b[title]")].map((element) => element.textContent);
const row = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name},`) });
const card = (name: string) => screen.getByRole("region", { name });
const view = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const order = (name: string) => fireEvent.click(screen.getByRole("radio", { name }));

let wide = true;
beforeAll(() => {
  window.matchMedia = ((query: string) => ({
    get matches() {
      return query.includes("min-width") && wide;
    },
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as never;
  global.ResizeObserver = class {
    constructor(private readonly tell: () => void) {}
    observe(element: Element) {
      Object.defineProperty(element, "clientWidth", { value: wide ? 888 : 366, configurable: true });
      Object.defineProperty(element, "clientHeight", { value: 690, configurable: true });
      this.tell();
    }
    unobserve() {}
    disconnect() {}
  } as never;
});
beforeEach(() => {
  wide = true;
  mockLoad.mockReset();
  mockLoad.mockResolvedValue(rows);
});

test("opens on the ranking: ten rows that link to their pages, and the first company beside them", () => {
  render(<Explorer {...props} />);
  expect(names()).toEqual(NAMES.slice(0, 10));
  expect(row("Alpha")).toHaveAccessibleName("Alpha, ALP, rank 1, 20.00% sold short, +1.00 points over 3 months");
  expect(row("Alpha")).toHaveAttribute("href", "/shorts/ALP");
  expect(row("Alpha")).toHaveAttribute("aria-pressed", "true");
  const alpha = card("Alpha");
  expect(within(alpha).getByText("Most shorted, ALP")).toBeInTheDocument();
  for (const figure of ["21.00%", "19.00%", "13 days", "$2.1b", "+5%"]) expect(within(alpha).getAllByText(figure).length).toBeGreaterThan(0);
  expect(within(alpha).getByRole("link", { name: /^Open Alpha/ })).toHaveAttribute("href", "/shorts/ALP");
  expect(screen.getByRole("link", { name: "All 781 reported positions" })).toHaveAttribute("href", "/shorts");
  expect(screen.getByText("Short sellers are crowded into uranium.")).toBeInTheDocument();
  expect(mockLoad).not.toHaveBeenCalled();
});

test("another company is shown where it is chosen, from a row or from the others in its industry", () => {
  render(<Explorer {...props} />);
  fireEvent.keyDown(row("Bravo"), { key: " " });
  expect(row("Alpha")).toHaveAttribute("aria-pressed", "false");
  const bravo = card("Bravo");
  expect(within(bravo).getByText("$340m")).toBeInTheDocument();
  expect(within(bravo).queryByText("Price, a month")).not.toBeInTheDocument();
  expect(within(bravo).getByRole("link", { name: "lithium" })).toHaveAttribute("href", "/themes/lithium");
  fireEvent.click(within(bravo).getByRole("button", { name: "DEL" }));
  expect(card("Delta")).toBeInTheDocument();
});

test("a press that asks for a new tab is left to the browser", () => {
  render(<Explorer {...props} />);
  document.addEventListener("click", (event) => event.preventDefault(), { once: true });
  fireEvent.click(row("Bravo"), { metaKey: true });
  expect(row("Bravo")).toHaveAttribute("aria-pressed", "false");
});

test("a question changes the order, the headline and the company together", async () => {
  render(<Explorer {...props} />);
  order("Added most");
  expect(names()[0]).toBe("Lima");
  expect(screen.getByText("Lima added most, from 6.90% to 9.00%.")).toBeInTheDocument();
  expect(card("Lima")).toBeInTheDocument();
  // Lima's history was not in the page: it is read once, with all the others.
  await waitFor(() => expect(within(card("Lima")).getByRole("img")).toBeInTheDocument());
  expect(mockLoad).toHaveBeenCalledTimes(1);
  expect(mockLoad).toHaveBeenCalledWith("3m", 100, 0, false, ["2026-12-08"]);
  order("Dropped most");
  expect(names()).toEqual(["Mike"]);
  fireEvent.click(screen.getByRole("button", { name: /^Lithium 6/ }));
  expect(screen.getByText("Nothing dropped in lithium.")).toBeInTheDocument();
  expect(screen.getByText(/No company to show/)).toBeInTheDocument();
  order("Most shorted");
  expect(screen.getByText("Six of the 20 most shorted companies are in lithium.")).toBeInTheDocument();
  expect(names()).toEqual(["Bravo", "Delta", "Foxtrot", "Hotel", "Juliet", "Lima"]);
});

test("the same company, order and industry stay from one view to the next", async () => {
  render(<Explorer {...props} />);
  fireEvent.click(row("Charlie"));
  view("Treemap");
  expect(document.querySelectorAll(".sh-ex-tile")).toHaveLength(13);
  expect(document.querySelector('[data-code="CHA"]')).toHaveAttribute("aria-pressed", "true");
  // Red is more sold short and green is less, and each says so with its sign.
  expect(document.querySelector('[data-code="LIM"]')).toHaveClass("is-2");
  expect(document.querySelector('[data-code="LIM"]')).toHaveTextContent("+2.10");
  expect(document.querySelector('[data-code="MIK"]')).toHaveClass("is--2");
  expect(document.querySelector('[data-code="MIK"]')).toHaveTextContent("−3.00");
  expect(screen.getByText(/Colour steps at 1, 2 and 4 points over 3 months/)).toBeInTheDocument();
  view("Field");
  expect(document.querySelectorAll(".sh-ex-dot")).toHaveLength(13);
  expect(card("Charlie")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /^Uranium 7/ }));
  expect(document.querySelectorAll(".sh-ex-dot")).toHaveLength(7);
  view("Lines");
  await waitFor(() => expect(document.querySelectorAll(".sh-ex-lines path")).toHaveLength(7));
  view("Ladder");
  expect(names()).toHaveLength(7);
});

test("a drawing is one stop for the keyboard, and the arrows go through it", () => {
  render(<Explorer {...props} />);
  view("Treemap");
  const stops = [...document.querySelectorAll<HTMLElement>('.sh-ex-tile[tabindex="0"]')];
  expect(stops.map(({ dataset }) => dataset.code)).toEqual(["ALP"]);
  stops[0]!.focus();
  fireEvent.keyDown(stops[0]!, { key: "ArrowRight" });
  const next = document.activeElement as HTMLElement;
  expect(next).toHaveClass("sh-ex-tile");
  expect(next).not.toBe(stops[0]);
  fireEvent.keyDown(next, { key: " " });
  expect(next).toHaveAttribute("aria-pressed", "true");
});

test("ten more are there at once, and a keyboard goes on to the first of them", async () => {
  render(<Explorer {...props} />);
  const more = screen.getByRole("button", { name: "Show 3 more" });
  more.focus();
  fireEvent.click(more);
  expect(names()).toEqual(NAMES);
  expect(screen.queryByRole("button", { name: /^Show/ })).not.toBeInTheDocument();
  expect(row("Kilo")).toHaveFocus();
  await waitFor(() => expect(row("Kilo").querySelector(".sh-ex-spark path")).not.toBeNull());
});

describe("as the reader scrolls", () => {
  const many = Array.from({ length: 45 }, (_, i): Company => ({ ...initial[i % 10]!, code: `C${i}`, name: `Company ${i + 1}`, rank: i + 1, pct: 20 - i / 5 }));
  let end = 0;
  const scroll = (to: number, top: number) => {
    end = top;
    Object.defineProperty(window, "scrollY", { value: to, configurable: true });
    fireEvent.scroll(window);
  };
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }), { detail: 1 });
  beforeEach(() => {
    mockLoad.mockResolvedValue(many);
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
    jest.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(() => ({ top: end }) as DOMRect);
  });
  afterEach(() => jest.restoreAllMocks());
  const opened = () => render(<Explorer {...props} initial={many} />);

  test("rows come by themselves after the first press, up to the last", () => {
    opened();
    scroll(100, 500);
    expect(names()).toHaveLength(10);
    press("Show 10 more");
    expect(names()).toHaveLength(20);
    // The end of the list is far away, then near, then over.
    scroll(200, 5000);
    expect(names()).toHaveLength(20);
    scroll(300, 1000);
    expect(names()).toHaveLength(30);
    expect(screen.getByText("30 of 45 shown")).toBeInTheDocument();
    scroll(400, 1000);
    scroll(500, 1000);
    expect(names()).toHaveLength(45);
    expect(screen.queryByRole("button", { name: /^Show/ })).not.toBeInTheDocument();
    expect(document.body).toHaveFocus();
  });

  test("none come on the way up, past the list, or from under a keyboard on the button", () => {
    opened();
    press("Show 10 more");
    scroll(900, 5000);
    scroll(800, 300);
    scroll(900, -40);
    expect(names()).toHaveLength(20);
    const more = screen.getByRole("button", { name: "Show 10 more" });
    more.focus();
    scroll(1000, 300);
    expect(names()).toHaveLength(20);
    fireEvent.click(more);
    expect(names()).toHaveLength(30);
    expect(row("Company 21")).toHaveFocus();
  });

  test.each([
    ["order", () => order("Added most")],
    ["industry", () => fireEvent.click(screen.getByRole("button", { name: /^Uranium/ }))],
    ["view", () => (view("Treemap"), view("Ladder"))],
    ["period", () => order("1Y")],
  ])("another %s starts the list again", async (_, change) => {
    opened();
    press("Show 10 more");
    scroll(100, 300);
    expect(names()).toHaveLength(30);
    change();
    await waitFor(() => expect(names()).toHaveLength(10));
    scroll(200, 300);
    expect(names()).toHaveLength(10);
  });
});

test("another period is read once; one that fails leaves the old one, and offers another try", async () => {
  render(<Explorer {...props} />);
  order("1Y");
  await waitFor(() => expect(row("Alpha")).toHaveAccessibleName(/over 1 year/));
  expect(mockLoad).toHaveBeenLastCalledWith("1y", 100, 0, false, ["2026-12-08"]);
  mockLoad.mockRejectedValue(new Error("unavailable"));
  order("5Y");
  expect(await screen.findByRole("alert")).toHaveTextContent("5Y did not load.");
  expect(screen.getByRole("radio", { name: "1Y" })).toBeChecked();
  expect(names()).toHaveLength(10);
  mockLoad.mockResolvedValue(rows);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.getByRole("radio", { name: "5Y" })).toBeChecked());
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  mockLoad.mockClear();
  order("1Y");
  expect(screen.getByRole("radio", { name: "1Y" })).toBeChecked();
  expect(mockLoad).not.toHaveBeenCalled();
});

test("charts that do not load are said to be missing, and are not asked for again and again", async () => {
  mockLoad.mockRejectedValue(new Error("unavailable"));
  render(<Explorer {...props} />);
  order("Added most");
  expect(await screen.findByRole("alert")).toHaveTextContent("Some of the charts did not load.");
  order("Dropped most");
  await act(async () => undefined);
  expect(mockLoad).toHaveBeenCalledTimes(1);
});

test("without a ranking it asks again, then says so; the search is there all along", async () => {
  mockLoad.mockRejectedValue(new Error("unavailable"));
  render(<Explorer {...props} initial={[]} headline={null} />);
  expect(screen.getByRole("link", { name: "Search" })).toBeInTheDocument();
  expect(document.querySelectorAll(".sh-ex-waiting li")).toHaveLength(10);
  expect(await screen.findByRole("alert")).toHaveTextContent("The ranking did not load");
  mockLoad.mockResolvedValue(rows);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(names()).toHaveLength(10));
});

test("after an incomplete report, what is read later keeps the last full one's figures and places", async () => {
  // The newest report has Mike first and lost most of the others.
  mockLoad.mockResolvedValue([...rows].reverse().map((one, i) => ({ ...one, rank: i + 1, pct: 3 })));
  render(<Explorer {...props} incomplete />);
  order("1Y");
  await waitFor(() => expect(row("Alpha")).toHaveAccessibleName(/rank 1, 20\.00% sold short.*over 1 year/));
  expect(names()).toEqual(NAMES.slice(0, 10));
});

describe("on a phone", () => {
  beforeEach(() => {
    wide = false;
  });

  test("a company opens under its own row, one at a time, and closes", () => {
    render(<Explorer {...props} />);
    expect(screen.queryByRole("region", { name: "Alpha" })).not.toBeInTheDocument();
    fireEvent.click(row("Bravo"));
    expect(row("Bravo").closest("li")).toContainElement(card("Bravo"));
    fireEvent.click(row("Charlie"));
    expect(screen.queryByRole("region", { name: "Bravo" })).not.toBeInTheDocument();
    fireEvent.click(row("Charlie"));
    expect(screen.queryByRole("region", { name: "Charlie" })).not.toBeInTheDocument();
  });

  test("the choices are the phone's own lists", () => {
    render(<Explorer {...props} />);
    fireEvent.change(screen.getByRole("combobox", { name: "Industry" }), { target: { value: "uranium" } });
    expect(names()).toHaveLength(7);
    fireEvent.change(screen.getByRole("combobox", { name: "Order" }), { target: { value: "down" } });
    expect(names()).toEqual(["Mike"]);
  });
});
