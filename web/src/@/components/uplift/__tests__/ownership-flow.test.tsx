import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { upliftOwnershipFlow } from "~/@/mocks/fixtures/uplift-ownership-flow";
import { interWidth, lettersWide } from "~/@/mocks/inter-widths";
import { OwnershipFlow } from "../people/ownership-flow";
import { OwnershipFlowPanel } from "../people/ownership-flow-panel";

let near: (() => void) | undefined;
let wide = 1232;
beforeEach(() => {
  near = undefined;
  wide = 1232;
  jest.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => wide);
  jest
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockReturnValue({ measureText: (text: string) => ({ width: lettersWide(text) }) } as unknown as RenderingContext);
  global.IntersectionObserver = class {
    constructor(private readonly seen: (entries: { isIntersecting: boolean }[]) => void) {}
    observe() {
      near = () => this.seen([{ isIntersecting: true }]);
    }
    unobserve() {}
    disconnect() {
      near = undefined;
    }
  } as unknown as typeof IntersectionObserver;
});
afterEach(() => jest.restoreAllMocks());

const answer = (ok: boolean, body: unknown) =>
  Promise.resolve({ ok, status: ok ? 200 : 502, json: () => Promise.resolve(body) }) as unknown as Promise<Response>;

describe("the panel", () => {
  it("asks for nothing until it comes near the screen, then draws", async () => {
    global.fetch = jest.fn(() => answer(true, upliftOwnershipFlow));
    render(<OwnershipFlowPanel />);
    expect(global.fetch).not.toHaveBeenCalled();
    act(() => near!());
    expect(await screen.findByRole("heading", { name: /Three index managers hold 76% of these stakes/ })).toBeInTheDocument();
    expect(global.fetch).toHaveBeenCalledWith("/api/ownership-flow");
  });

  it.each([
    ["the read fails", false, { error: "unavailable" }],
    ["there are no stakes", true, { ...upliftOwnershipFlow, stakes: [] }],
  ])("points to the chart below when %s", async (_, ok, body) => {
    global.fetch = jest.fn(() => answer(ok, body));
    render(<OwnershipFlowPanel />);
    act(() => near!());
    await waitFor(() => expect(screen.getByText(/Every type of holder is in the chart below/)).toBeInTheDocument());
  });
});

describe("the chart", () => {
  const chart = () => screen.getByRole("group", { name: /^Flow chart/ });
  const box = (name: RegExp | string) => within(chart()).getByRole("button", { name });
  const crumbs = () => within(screen.getByRole("list", { name: "Chosen" })).getAllByRole("button").map((button) => button.textContent);

  it("opens with every type, holder, industry and the largest companies, and no figures beside it", () => {
    render(<OwnershipFlow data={upliftOwnershipFlow} />);
    expect(within(chart()).getAllByRole("button")).toHaveLength(5 + 10 + 8 + 11);
    expect(box("State Street, $192.9B, 175 stakes")).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("list", { name: "Chosen" })).not.toBeInTheDocument();
  });

  it("follows a holder into an industry, and steps back with Escape", () => {
    render(<OwnershipFlow data={upliftOwnershipFlow} />);
    fireEvent.click(box(/^AustralianSuper,/));
    fireEvent.click(box(/^Materials,/));
    expect(crumbs()).toEqual(["Super funds", "AustralianSuper", "Materials", "Show everything"]);
    expect(screen.getByRole("heading", { name: "AustralianSuper in Materials" })).toBeInTheDocument();
    expect(screen.getByText("15 of 54 stakes")).toBeInTheDocument();
    expect(screen.getByText("$15.8B", { selector: "p" })).toBeInTheDocument();
    expect(screen.getByText(/^Estimated, 25% of all it has declared/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Evolution Mining" })).toHaveAttribute("href", "/ownership/stocks/EVN");
    fireEvent.keyDown(box(/^Materials,/), { key: "Escape" });
    expect(crumbs()).toEqual(["Super funds", "AustralianSuper", "Show everything"]);
    fireEvent.click(screen.getByRole("button", { name: "Show everything" }));
    expect(screen.queryByRole("list", { name: "Chosen" })).not.toBeInTheDocument();
  });

  it("lists who holds a company when the company is chosen", () => {
    render(<OwnershipFlow data={upliftOwnershipFlow} />);
    fireEvent.click(box(/^BHP Group,/));
    expect(screen.getByRole("heading", { name: "BHP Group" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "State Street" })).toHaveAttribute("href", "/ownership/state-street");
    expect(screen.getByRole("link", { name: "Open BHP" })).toHaveAttribute("href", "/ownership/stocks/BHP");
  });

  it("moves with the arrow keys, one stop of the Tab key to a column", () => {
    render(<OwnershipFlow data={upliftOwnershipFlow} />);
    expect(within(chart()).getAllByRole("button").filter((button) => button.tabIndex === 0)).toHaveLength(4);
    act(() => box(/^Index managers,/).focus());
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(box(/^Super funds,/));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowRight" });
    expect(document.activeElement).toBe(box(/^AustralianSuper,/));
    expect(document.activeElement).toHaveProperty("tabIndex", 0);
  });

  it("counts the stakes instead of their value", () => {
    render(<OwnershipFlow data={upliftOwnershipFlow} />);
    fireEvent.click(screen.getByRole("button", { name: "Number of stakes" }));
    expect(box("State Street, 175, 175 stakes")).toBeInTheDocument();
  });

  it("shows two columns at a time on a phone, and moves along when a name is chosen", () => {
    wide = 343;
    render(<OwnershipFlow data={upliftOwnershipFlow} />);
    expect(within(chart()).getAllByRole("button")).toHaveLength(5 + 10);
    fireEvent.click(box(/^Super funds,/));
    expect(screen.getByRole("button", { name: "Holder" })).toHaveAttribute("aria-pressed", "true");
    expect(box(/^Materials,/)).toBeInTheDocument();
  });

  it("gives the same stakes as a table, with the day of each notice", () => {
    render(<OwnershipFlow data={upliftOwnershipFlow} />);
    fireEvent.click(box(/^AustralianSuper,/));
    const table = screen.getByText("The stakes as a table").closest("details")!;
    table.open = true;
    fireEvent(table, new Event("toggle"));
    expect(within(table).getAllByRole("row")).toHaveLength(51);
    expect(within(table).getByRole("row", { name: /Evolution Mining/ })).toHaveTextContent("15.07%14 Oct 2026$4.2B");
    fireEvent.click(within(table).getByRole("button", { name: "Show all 54" }));
    expect(within(table).getAllByRole("row")).toHaveLength(55);
  });
});

/** The widths buttons have inside on the narrowest phone, from people.css. */
it("keeps every button's words inside it on a 320px phone", () => {
  const words = (text: string) => interWidth(text, 14);
  const measures = ["Estimated value", "Number of stakes"].reduce((sum, text) => sum + words(text) + 2 * 8, 0);
  expect(measures + 2 + 2 * 4).toBeLessThanOrEqual(288);
  for (const step of ["Type", "Holder", "Industry"]) expect(words(step) + 16).toBeLessThanOrEqual((288 - 8 - 4) / 3);
});
