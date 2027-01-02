import "@testing-library/jest-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { toHomeRow } from "~/@/lib/uplift/home-shorts";
import type { Day } from "~/@/lib/uplift/read-the-day";
import { DayTiles } from "../home/day-tiles";
import { LeadTile } from "../home/lead-tile";
import { MovingPicture } from "../home/moving-picture";

let mockMoving = true;
jest.mock("../quiet-motion", () => ({ useQuietMotion: (_: unknown, on: boolean) => on && mockMoving }));
jest.mock("~/@/lib/utils", () => jest.requireActual<object>("~/@/lib/utils"));

const industry = (word: string, picture: "desert" | null, codes: string[]): Day["slots"][number] => ({
  kind: "industry",
  industry: { slug: word.replace(" ", "-"), word, picture, codes },
});
const row = { code: "FLT", name: "Flight Centre", pct: 12.61, series: { start: "2026-11-02", days: [0, 20, 30, 39, 43, 46], values: [9, 10, 11, 11, 11.27, 12.61] } };

beforeEach(() => {
  window.matchMedia = ((media: string) => ({ matches: true, media })) as never;
});

test("the tile that speaks, and an industry beside it, each a link", () => {
  render(
    <DayTiles
      hasLead
      day={{ headline: "Short sellers are crowded into uranium and data centres.", slots: [industry("uranium", "desert", ["PDN", "BOE", "LOT", "DYL"]), industry("data centres", null, ["NXT", "MAQ"])] }}
    />,
  );
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Australia’s most shorted stocks");
  expect(screen.getByText(/^Short sellers are crowded/).closest("section")).toHaveClass("is-long");
  expect(screen.getByRole("link", { name: /^Uranium/ })).toHaveAttribute("href", "/themes/uranium");
  expect(screen.getByText("Four of the 20 most shorted")).toBeInTheDocument();
  // With no picture, its companies stand in for one.
  const plain = screen.getByRole("link", { name: /^Data centres/ });
  expect(plain).toHaveClass("is-plain");
  expect(plain.querySelector(".sh-at-pic")).toBeNull();
  expect(screen.getByRole("link", { name: "Search" })).toBeInTheDocument();
});

test("the week's move takes a tile that has no industry", () => {
  render(<DayTiles hasLead day={{ headline: "Short sellers are spread across the market.", slots: [{ kind: "move", move: { row, points: 1.61, since: 3 } }] }} />);
  const tile = screen.getByRole("link", { name: /Biggest rise this week/ });
  expect(tile).toHaveAttribute("href", "/shorts/FLT");
  expect(tile).toHaveTextContent("+1.61 points");
  expect(tile).toHaveTextContent("12.61% sold short");
});

test("without a report there is still the title and the search, and nothing beside them", () => {
  render(<DayTiles day={null} hasLead={false} />);
  expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(document.querySelectorAll(".sh-at-tile")).toHaveLength(1);
});

test("the most shorted company: its figure, its high and its low, and the day under the pointer", () => {
  const lead = toHomeRow(
    {
      productCode: "LYC",
      name: "Lynas",
      latestShortPosition: 17.07,
      points: [
        { timestamp: "2026-10-01T00:00:00Z", shortPosition: 10.15 },
        { timestamp: "2026-11-10T00:00:00Z", shortPosition: 17.17 },
        { timestamp: "2026-12-18T00:00:00Z", shortPosition: 17.07 },
      ],
    },
    1,
  );
  const { rerender } = render(<LeadTile row={lead} />);
  const tile = screen.getByRole("link", { name: /^Lynas.* 17\.07% sold short, high 17\.17% and low 10\.15%/ });
  expect(tile).toHaveAttribute("href", "/shorts/LYC");
  expect(screen.getByText("High 17.17%")).toBeInTheDocument();
  // Nothing but the line: no picture, and the months it runs through.
  expect(tile.querySelector(".sh-at-land img, .sh-at-land video")).toBeNull();
  expect([...tile.querySelectorAll(".sh-at-months small")].map((month) => month.textContent)).toEqual(["Oct", "Nov", "Dec"]);
  // Each figure stands away from its ring.
  expect(screen.getByText("High 17.17%")).toHaveClass("is-left");
  expect(screen.getByText("Low 10.15%")).not.toHaveClass("is-left");
  const land = tile.querySelector<HTMLElement>(".sh-at-land")!;
  tile.querySelector(".sh-at-plot")!.getBoundingClientRect = () => ({ left: 0, width: 100 }) as DOMRect;
  const point = (type: string, pointerType: string, clientX: number) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX, detail: 1 });
    act(() => void land.dispatchEvent(Object.assign(event, { pointerType })));
    return event;
  };
  point("pointermove", "mouse", 52);
  expect(screen.getByText("10 Nov 17.17%")).toBeInTheDocument();
  // A finger that slides along the line reads it, and does not open the page.
  point("pointermove", "mouse", 0);
  point("pointerdown", "touch", 20);
  point("pointermove", "touch", 52);
  expect(screen.getByText("10 Nov 17.17%")).toBeInTheDocument();
  point("pointerup", "touch", 52);
  expect(screen.queryByText("10 Nov 17.17%")).toBeNull();
  expect(point("click", "touch", 52).defaultPrevented).toBe(true);
  // Without its history there is the figure alone.
  rerender(<LeadTile row={{ ...lead, series: { start: "", days: [], values: [] } }} />);
  expect(document.querySelector(".sh-at-land")).toBeNull();
});

describe("a tile's clip", () => {
  const device = (wide: boolean, more: object = {}) => {
    window.matchMedia = ((media: string) => ({ matches: wide, media })) as never;
    Object.defineProperties(navigator, {
      connection: { value: undefined, configurable: true },
      deviceMemory: { value: 8, configurable: true },
    });
    for (const [key, value] of Object.entries(more)) Object.defineProperty(navigator, key, { value: value as unknown, configurable: true });
  };
  const show = (first: boolean) => {
    render(<MovingPicture name="desert" first={first} />);
    act(() => void jest.advanceTimersByTime(1000));
    return document.querySelector("video");
  };
  const play = jest.fn(() => Promise.resolve());
  beforeEach(() => {
    jest.useFakeTimers();
    mockMoving = true;
    window.HTMLMediaElement.prototype.play = play;
    window.HTMLMediaElement.prototype.pause = jest.fn();
  });
  afterEach(() => jest.useRealTimers());

  test("comes after the page, over a still that stays, and shows once it plays", () => {
    device(true);
    const video = show(true)!;
    expect(video.src).toContain("/atlas/desert.mp4");
    expect(video).not.toHaveClass("is-on");
    fireEvent.playing(video);
    expect(video).toHaveClass("is-on");
    expect(document.querySelector("img")).toHaveAttribute("src", expect.stringContaining("desert-900.webp"));
  });

  test("on a phone is a smaller file, and only the first tile's", () => {
    device(false);
    expect(show(true)!.src).toContain("/atlas/desert-800.mp4");
    document.body.innerHTML = "";
    expect(show(false)).toBeNull();
  });

  test.each([
    ["a slow connection", { connection: { effectiveType: "3g" } }],
    ["a small memory", { deviceMemory: 2 }],
  ])("is not asked for on %s", (_, more) => {
    device(true, more);
    expect(show(true)).toBeNull();
  });

  test("is not fetched while nothing may move", () => {
    device(true);
    mockMoving = false;
    expect(show(true)!.getAttribute("src")).toBeNull();
  });
});
