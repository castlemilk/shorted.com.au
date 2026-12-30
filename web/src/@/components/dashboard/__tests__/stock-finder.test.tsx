import { act, fireEvent, render, screen } from "@testing-library/react";
import { StockSelector } from "~/@/components/widgets/stock-selector";
import { searchStocksClient } from "~/app/actions/searchStocks";
import { StockFinder } from "../stock-finder";

jest.mock("~/app/actions/searchStocks", () => ({ searchStocksClient: jest.fn() }));
const search = searchStocksClient as unknown as jest.Mock;

const stock = (productCode: string, name: string) => ({
  productCode,
  name,
  industry: "Banks",
  percentageShorted: 1.2,
});
const CBA = stock("CBA", "Commonwealth Bank");
const CBO = stock("CBO", "Cobram Estate");

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  search.mockReset().mockResolvedValue({ stocks: [CBO, CBA] });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const field = () => document.querySelector("input[type=text]") as HTMLInputElement;
const type = (text: string) => fireEvent.change(field(), { target: { value: text } });
const settle = () => act(() => jest.advanceTimersByTimeAsync(300));
const enter = () => fireEvent.keyDown(field(), { key: "Enter" });

test("a failed search says so and can be tried again, it does not say that no stock was found", async () => {
  search.mockResolvedValueOnce(null);
  render(<StockFinder taken={[]} onAdd={jest.fn()} />);
  type("bank");
  await settle();
  expect(screen.getByRole("status")).toHaveTextContent("The search did not answer.");
  expect(screen.queryByText(/No stocks found/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await settle();
  expect(screen.getAllByRole("option")).toHaveLength(2);
  expect(screen.queryByRole("status")).toBeNull();
});

test("says nothing before the search has answered, then that nothing matched", async () => {
  search.mockResolvedValue({ stocks: [] });
  render(<StockFinder taken={[]} onAdd={jest.fn()} />);
  type("zzzz");
  expect(screen.queryByRole("status")).toBeNull();
  await settle();
  expect(screen.getByRole("status")).toHaveTextContent('No stocks found for "ZZZZ"');
});

test("a slow answer to an earlier text does not replace the newer one", async () => {
  let slow: (answer: unknown) => void = () => undefined;
  search.mockReturnValueOnce(new Promise((resolve) => (slow = resolve)));
  render(<StockFinder taken={[]} onAdd={jest.fn()} />);
  type("c");
  await settle();
  search.mockResolvedValueOnce({ stocks: [CBA] });
  type("cba");
  await settle();
  await act(async () => slow({ stocks: [CBO] }));
  expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
    expect.stringContaining("CBA"),
  ]);
});

test("Enter adds the code that was typed, not the first match of what was typed before", async () => {
  const add = jest.fn();
  render(<StockFinder taken={[]} onAdd={add} />);
  type("cb");
  await settle();
  type("cba");
  enter();
  expect(add).toHaveBeenCalledTimes(1);
  expect(add).toHaveBeenCalledWith("CBA");
});

test("Enter on a name adds its first match, and never the name as if it were a code", async () => {
  const add = jest.fn();
  render(<StockFinder taken={[]} onAdd={add} />);
  type("commonwealth");
  enter();
  expect(add).not.toHaveBeenCalled();
  search.mockResolvedValue({ stocks: [CBA] });
  await settle();
  enter();
  expect(add).toHaveBeenCalledWith("CBA");
});

test("the arrows pick a match, and a stock in the list is not added twice", async () => {
  const add = jest.fn();
  render(<StockFinder taken={["CBO"]} onAdd={add} />);
  type("cb");
  await settle();
  fireEvent.keyDown(field(), { key: "ArrowDown" });
  enter();
  expect(add).not.toHaveBeenCalled();
  fireEvent.keyDown(field(), { key: "ArrowDown" });
  expect(field()).toHaveAttribute("aria-activedescendant", screen.getAllByRole("option")[1]!.id);
  enter();
  expect(add).toHaveBeenCalledWith("CBA");
});

test("the settings of a tile add what was typed too, and say when the search failed", async () => {
  const change = jest.fn();
  render(<StockSelector selectedStocks={["BHP"]} onStocksChange={change} />);
  fireEvent.click(screen.getByRole("button", { name: /Add Stock/ }));
  type("cb");
  await settle();
  type("cba");
  enter();
  expect(change).toHaveBeenCalledWith(["BHP", "CBA"]);
  search.mockResolvedValue(null);
  type("anz");
  await settle();
  expect(screen.getByRole("status")).toHaveTextContent("The search did not answer.");
  expect(screen.getByRole("button", { name: "Add ANZ" })).toBeInTheDocument();
});
