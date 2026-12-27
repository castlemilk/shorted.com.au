import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toHomeRow } from "~/@/lib/uplift/home-shorts";
import { ShortList } from "../home/short-list";

const mockLoad = jest.fn();
jest.mock("../home/load-rows", () => ({ loadRows: (...args: unknown[]) => mockLoad(...args) as unknown }));

const point = (day: string, shortPosition: number) => ({ timestamp: `${day}T00:00:00Z`, shortPosition });
const history = [point("2026-12-01", 4), point("2026-12-18", 5)];
const row = (points: typeof history) =>
  toHomeRow({ productCode: "BHP", name: "BHP", latestShortPosition: 5, points }, 1);

test("a list that came without its history reads it, and every row gets its chart", async () => {
  mockLoad.mockResolvedValue([row(history)]);
  render(<ShortList initialRows={[row([])]} />);
  expect(screen.getByRole("img", { name: /not enough data/ })).toBeInTheDocument();
  await waitFor(() => expect(screen.getByRole("img", { name: /latest 5\.00%/ })).toBeInTheDocument());
  expect(mockLoad).toHaveBeenCalledWith("3m", 10, 0, false);
});

test("a list with its history asks for nothing", () => {
  mockLoad.mockClear();
  render(<ShortList initialRows={[row(history)]} />);
  expect(mockLoad).not.toHaveBeenCalled();
});

test("a list whose ranking did not load asks again, then says so and offers another try", async () => {
  mockLoad.mockReset().mockRejectedValue(new Error("unavailable"));
  render(<ShortList initialRows={[]} />);
  expect(screen.getByRole("status")).toHaveTextContent("Loading the ranking");
  expect(await screen.findByRole("alert")).toHaveTextContent("The ranking did not load");
  expect(screen.queryByRole("button", { name: /Load 10 more/ })).not.toBeInTheDocument();
  mockLoad.mockResolvedValue([row(history)]);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("link", { name: /BHP, BHP, rank 1/ })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
