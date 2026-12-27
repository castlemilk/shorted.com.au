import "@testing-library/jest-dom";
import { render, screen, waitFor } from "@testing-library/react";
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
