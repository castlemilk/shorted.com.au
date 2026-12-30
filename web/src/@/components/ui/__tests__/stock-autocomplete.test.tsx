import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { searchStocksClient } from "~/app/actions/searchStocks";
import { StockAutocomplete } from "../stock-autocomplete";

jest.mock("~/app/actions/searchStocks", () => ({ searchStocksClient: jest.fn() }));
const search = searchStocksClient as unknown as jest.Mock;

function Field({ onSelect }: { onSelect?: (stock: { code: string }) => void }) {
  const [value, setValue] = useState("");
  return <StockAutocomplete value={value} onChange={setValue} onSelect={onSelect} />;
}
const type = (text: string) =>
  fireEvent.change(screen.getByRole("combobox"), { target: { value: text } });
const settle = () => act(() => jest.advanceTimersByTimeAsync(300));

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  search.mockResolvedValue({ stocks: [{ productCode: "DRO", name: "Droneshield Limited" }] });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test("finds any listed company by name, and the pick closes the list", async () => {
  const onSelect = jest.fn();
  render(<Field onSelect={onSelect} />);
  type("drone");
  await settle();
  expect(search).toHaveBeenCalledWith("DRONE", 8);
  fireEvent.click(screen.getByRole("option", { name: /DRO/ }));
  expect(screen.getByRole("combobox")).toHaveValue("DRO");
  expect(onSelect).toHaveBeenCalledWith({ code: "DRO", name: "Droneshield Limited" });
  await settle();
  expect(screen.queryByRole("option")).toBeNull();
  expect(search).toHaveBeenCalledTimes(1);
});

test("a search that fails leaves the code to be typed, and offers no made-up list", async () => {
  search.mockResolvedValue(null);
  render(<Field />);
  type("c");
  await settle();
  expect(screen.getByRole("status")).toHaveTextContent("You can still type the code.");
  expect(screen.queryByRole("option")).toBeNull();
});
