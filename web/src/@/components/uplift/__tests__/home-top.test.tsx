import "@testing-library/jest-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import type { DayStory } from "~/@/lib/uplift/home-day";
import { pictureFor } from "~/@/lib/uplift/home-pictures";
import { HomeTop } from "../home/home-top";

let mockTheme: string | undefined = "dark";
jest.mock("next-themes", () => ({ useTheme: () => ({ resolvedTheme: mockTheme }) }));
jest.mock("../quiet-motion", () => ({ useQuietMotion: () => false }));
jest.mock("~/@/lib/utils", () => jest.requireActual<object>("~/@/lib/utils"));

const story: DayStory = {
  kind: "move",
  date: "2026-12-18",
  since: "2026-12-17",
  lead: { code: "BMN", name: "Bannerman Energy", industry: "Energy", change: 4.27, from: 12, to: 9, passed: ["BOE", "PLS", "VUL"] },
  sides: [{ label: "Biggest fall", code: "VUL", name: "Vulcan Energy", change: -1.85, from: 9, to: 15 }],
};
const still = () => document.querySelector(".sh-art-night img")?.getAttribute("src");

test("the newest report's story, dated, over its industry's picture", () => {
  render(<HomeTop story={story} />);
  expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("What changed on 18 December");
  expect(screen.getByText(/\+4\.27/)).toHaveTextContent("+4.27 points");
  expect(screen.getByRole("link", { name: /Bannerman Energy/ })).toHaveAttribute("href", "/shorts/BMN");
  expect(screen.getByRole("link", { name: /Vulcan Energy/ })).toHaveTextContent("−1.859th to 15th");
  expect(still()).toContain("cave-night-wide.webp");
  const climb = screen.getByRole("img", { name: /was 12th on 17 December and 9th on 18 December, passing 3 companies/ });
  fireEvent.pointerDown(climb.querySelectorAll(".sh-climb-bead")[2]!);
  expect(climb).toHaveTextContent("Passed VUL");
  // A finger that lifts has left the bead; the answer stays until the next press elsewhere.
  const lift = new MouseEvent("pointerout", { bubbles: true, relatedTarget: document.body });
  Object.assign(lift, { pointerType: "touch" });
  fireEvent(climb.querySelectorAll(".sh-climb-bead")[2]!, lift);
  expect(climb).toHaveTextContent("Passed VUL");
  fireEvent.pointerDown(document.body);
  expect(climb).not.toHaveTextContent("Passed VUL");
});

test("a company that fell went below the others, not past them", () => {
  render(<HomeTop story={{ ...story, lead: { ...story.lead!, change: -1.84, from: 9, to: 12 } }} />);
  const climb = screen.getByRole("img", { name: /9th on 17 December and 12th on 18 December, falling below 3 companies/ });
  fireEvent.pointerDown(climb.querySelectorAll(".sh-climb-bead")[0]!);
  expect(climb).toHaveTextContent("Fell below BOE");
});

test("a quiet day says so, and dates the month's move at both ends", () => {
  render(<HomeTop story={{ ...story, kind: "quiet", since: "2026-11-18" }} />);
  expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("A quiet 18 December");
  expect(screen.getByText(/since 18 November/)).toBeInTheDocument();
});

test("a report that looks incomplete is not compared with anything", () => {
  render(
    <HomeTop
      story={{ kind: "incomplete", date: "2026-12-10", since: "2026-12-09", sides: [], together: { count: 19, of: 20, way: "fell" } }}
    />,
  );
  expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("The 10 December report looks incomplete");
  expect(screen.getByText(/19 of 20/)).toHaveTextContent("19 of 20 fell at once");
  expect(document.querySelector(".sh-climb")).toBeNull();
});

test("with no story there is still the search, over the coast", () => {
  render(<HomeTop story={null} />);
  expect(screen.getByRole("link", { name: "Search" })).toBeInTheDocument();
  expect(screen.queryByRole("heading", { level: 2 })).not.toBeInTheDocument();
  expect(still()).toContain("coast-night-wide.webp");
});

// The server knows no theme and the browser does, from its first drawing on. A page that differed
// there was drawn again from nothing.
test("the browser's first drawing is the server's; the clip comes after it", async () => {
  jest.useFakeTimers();
  jest.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => undefined);
  mockTheme = undefined;
  const page = document.createElement("div");
  page.innerHTML = renderToString(<HomeTop story={story} />);
  document.body.append(page);
  mockTheme = "dark";
  const differs = jest.fn();
  const root = await act(async () => hydrateRoot(page, <HomeTop story={story} />, { onRecoverableError: differs }));
  expect(differs).not.toHaveBeenCalled();
  expect(page.querySelector("video")).toBeNull();
  act(() => void jest.advanceTimersByTime(700));
  expect(page.querySelector("video")).not.toBeNull();
  act(() => root.unmount());
  page.remove();
  jest.useRealTimers();
});

test("each industry's landscape, and none for those without one", () => {
  expect(["Materials", "Banks", "Utilities", undefined].map(pictureFor)).toEqual(["ponds", "suburb", null, null]);
});
