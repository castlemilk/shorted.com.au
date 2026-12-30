import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { toHomeRow, toHomeStock, type HomeRow } from "~/@/lib/uplift/home-shorts";
import { HomeRanking } from "../home/home-ranking";

const mockLoad = jest.fn();
jest.mock("../home/load-rows", () => ({ loadRows: (...args: unknown[]) => mockLoad(...args) as unknown }));
jest.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "unauthenticated" }) }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("~/@/lib/utils", () => jest.requireActual<object>("~/@/lib/utils"));

const NAMES = ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot", "Golf", "Hotel", "India", "Juliet", "Kilo", "Lima", "Mike"];
/** Shorter and shorter, and each with a bigger rise than the one above it. */
const all: HomeRow[] = NAMES.map((name, i) => {
  const pct = 20 - i;
  return toHomeRow(
    {
      productCode: name.slice(0, 3).toUpperCase(),
      name,
      latestShortPosition: pct,
      points: [
        { timestamp: "2026-10-01T00:00:00Z", shortPosition: pct - 1 - i / 10 },
        { timestamp: "2026-11-10T00:00:00Z", shortPosition: pct + 1 },
        { timestamp: "2026-12-18T00:00:00Z", shortPosition: pct },
      ],
    },
    i + 1,
    i % 2 ? "Energy" : "Utilities",
  );
});
const props = {
  initialRows: all.slice(0, 10),
  initialStocks: all.map(toHomeStock),
  facts: { ALP: { days: 13.2, dollars: 2.14e9, price: 5.4 }, BRA: { dollars: 3.4e8 } },
  leaveOut: ["2026-12-08"],
  reported: 781,
  asOf: "2026-12-18",
};
const names = () =>
  [...document.querySelectorAll(".sh-rk-li b")].map((element) => element.textContent);
const row = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name},`) });

beforeAll(() => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as never;
  global.ResizeObserver = class {
    constructor(private readonly tell: () => void) {}
    observe(element: Element) {
      Object.defineProperty(element, "clientWidth", { value: 1200, configurable: true });
      Object.defineProperty(element, "clientHeight", { value: 540, configurable: true });
      this.tell();
    }
    unobserve() {}
    disconnect() {}
  } as never;
});
beforeEach(() => mockLoad.mockReset());

test("each row names its high and its low, and links to its stock's page", () => {
  render(<HomeRanking {...props} />);
  expect(names()).toEqual(NAMES.slice(0, 10));
  expect(row("Alpha")).toHaveAccessibleName(
    "Alpha, ALP, rank 1, 20.00% sold short, +1.00 points over 3 months, high 21.00%, low 19.00%",
  );
  expect(row("Alpha")).toHaveAttribute("href", "/shorts/ALP");
  expect(within(row("Alpha")).getByText("21.00%")).toBeInTheDocument();
  expect(within(row("Alpha")).getByText("19.00%")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "All 781 reported positions" })).toHaveAttribute("href", "/shorts");
  expect(mockLoad).not.toHaveBeenCalled();
});

test("a row opens in place, one at a time, and shows only the figures there are", () => {
  render(<HomeRanking {...props} />);
  fireEvent.click(row("Alpha"));
  expect(row("Alpha")).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByText("13 days")).toBeInTheDocument();
  expect(screen.getByText("$2.1b")).toBeInTheDocument();
  expect(screen.getByText("+5%")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: /^Open Alpha/ })).toHaveAttribute("href", "/shorts/ALP");
  fireEvent.keyDown(row("Bravo"), { key: " " });
  expect(row("Alpha")).toHaveAttribute("aria-expanded", "false");
  expect(row("Bravo")).toHaveAttribute("aria-expanded", "true");
  const bravo = row("Bravo").closest("li")!;
  expect(within(bravo).getByText("$340m")).toBeInTheDocument();
  expect(within(bravo).queryByText("share price in a month")).not.toBeInTheDocument();
});

test("a press that asks for a new tab is left to the browser", () => {
  render(<HomeRanking {...props} />);
  document.addEventListener("click", (event) => event.preventDefault(), { once: true });
  fireEvent.click(row("Alpha"), { metaKey: true });
  expect(row("Alpha")).toHaveAttribute("aria-expanded", "false");
});

test("the list can be ordered by change", () => {
  render(<HomeRanking {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Change" }));
  expect(names()[0]).toBe("Juliet");
  expect(screen.getByRole("button", { name: "Change" })).toHaveAttribute("aria-pressed", "true");
  fireEvent.click(screen.getByRole("button", { name: "Sold short" }));
  expect(names()[0]).toBe("Alpha");
});

test("ten more go from the map to the list, never in both", async () => {
  mockLoad.mockResolvedValue(all.slice(10));
  render(<HomeRanking {...props} />);
  const tile = (name: string) => screen.queryByRole("link", { name: new RegExp(`^${name},`) });
  expect(tile("Kilo")).toBeInTheDocument();
  expect(tile("Alpha")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Show 10 more" }));
  await waitFor(() => expect(names()).toContain("Kilo"));
  expect(mockLoad).toHaveBeenCalledWith("3m", 10, 10, false, ["2026-12-08"]);
  expect(tile("Kilo")).not.toBeInTheDocument();
});

test("a tile opens a card beside it, and Escape gives the keyboard back", () => {
  render(<HomeRanking {...props} />);
  const tile = screen.getByRole("link", { name: /^Lima,/ });
  fireEvent.click(tile);
  const card = screen.getByRole("dialog", { name: "Lima" });
  expect(within(card).getByText("9.00%")).toBeInTheDocument();
  expect(within(card).getByRole("link", { name: "Open Lima" })).toHaveFocus();
  fireEvent.keyDown(document, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(tile).toHaveFocus();
});

test("the list and the map take a new period together; one that fails leaves the old one", async () => {
  mockLoad.mockResolvedValueOnce(all.slice(0, 10)).mockResolvedValueOnce(all);
  render(<HomeRanking {...props} />);
  fireEvent.click(screen.getByRole("radio", { name: "1Y" }));
  await waitFor(() => expect(mockLoad).toHaveBeenCalledWith("1y", 100, 0, false, ["2026-12-08"]));
  expect(row("Alpha")).toHaveAccessibleName(/over 1 year/);
  mockLoad.mockRejectedValue(new Error("unavailable"));
  fireEvent.click(screen.getByRole("radio", { name: "5Y" }));
  expect(await screen.findByRole("alert")).toHaveTextContent("That did not load");
  expect(screen.getByRole("radio", { name: "1Y" })).toBeChecked();
  expect(names()).toHaveLength(10);

  // Another try is for the period that failed, not for ten more of the old one.
  mockLoad.mockClear();
  mockLoad.mockResolvedValue(all.slice(0, 10));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(screen.getByRole("radio", { name: "5Y" })).toBeChecked());
  expect(mockLoad.mock.calls[0]).toEqual(["5y", 10, 0, false, ["2026-12-08"]]);
});

test("a mouse shows its day on every row; a finger's slide asks one row and does not open it", () => {
  render(<HomeRanking {...props} />);
  const line = (name: string) => row(name).querySelector<HTMLElement>(".sh-rk-line")!;
  const plot = line("Alpha").querySelector(".sh-rl-plot")!;
  plot.getBoundingClientRect = () => ({ left: 0, width: 100 }) as DOMRect;
  const move = (type: string, clientX: number, pointerType: string) => {
    const event = new MouseEvent(type, { bubbles: true, clientX, clientY: 5 });
    Object.assign(event, { pointerType, pointerId: 1 });
    act(() => void line("Alpha").dispatchEvent(event));
  };
  move("pointermove", 51, "mouse");
  expect(document.querySelectorAll(".sh-rl--at")).toHaveLength(10);
  expect(within(line("Alpha")).getByText(/10 Nov/)).toBeInTheDocument();
  expect(row("Bravo").querySelector(".sh-rk-si")).toHaveTextContent("20.00%");
  move("pointerout", 51, "mouse");
  expect(document.querySelectorAll(".sh-rl--at")).toHaveLength(0);

  move("pointerdown", 10, "touch");
  move("pointermove", 13, "touch");
  expect(document.querySelectorAll(".sh-rl--at")).toHaveLength(0);
  move("pointermove", 51, "touch");
  expect(document.querySelectorAll(".sh-rl--at")).toHaveLength(1);
  move("pointerup", 51, "touch");
  fireEvent.click(row("Alpha"), { detail: 1 });
  expect(row("Alpha")).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(row("Alpha"));
  expect(row("Alpha")).toHaveAttribute("aria-expanded", "true");
});

test("a list that came without its history reads it, and every row gets its line", async () => {
  mockLoad.mockResolvedValue(all.slice(0, 1));
  const bare = toHomeRow({ productCode: "ALP", name: "Alpha", latestShortPosition: 20, points: [] }, 1);
  render(<HomeRanking {...props} initialRows={[bare]} />);
  expect(document.querySelector(".sh-rl path")).toBeNull();
  await waitFor(() => expect(document.querySelector(".sh-rl path")).not.toBeNull());
  expect(mockLoad).toHaveBeenCalledWith("3m", 10, 0, false, ["2026-12-08"]);
});

test("a list whose ranking did not load asks again, then says so and offers another try", async () => {
  mockLoad.mockRejectedValue(new Error("unavailable"));
  render(<HomeRanking {...props} initialRows={[]} initialStocks={[]} />);
  expect(document.querySelectorAll(".sh-rk-li.is-waiting")).toHaveLength(10);
  expect(await screen.findByRole("alert")).toHaveTextContent("The ranking did not load");
  mockLoad.mockResolvedValue(all.slice(0, 1));
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(names()).toEqual(["Alpha"]));
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
