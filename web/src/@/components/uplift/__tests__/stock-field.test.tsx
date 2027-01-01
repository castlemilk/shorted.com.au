import "@testing-library/jest-dom";
import { useState } from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import type { StockMatch } from "../search/data";

const mockFind = jest.fn<Promise<StockMatch[]>, [string, AbortSignal]>();
jest.mock("../search/data", () => ({
  ...jest.requireActual<typeof import("../search/data")>("../search/data"),
  findStocks: (term: string, signal: AbortSignal) => mockFind(term, signal),
}));

import { StockField } from "../page/stock-field";

const PLS = { productCode: "PLS", name: "Pilbara Minerals", percentageShorted: 12.3 };
const MIN = { productCode: "MIN", name: "Mineral Resources", percentageShorted: 9.1 };
const sent = jest.fn();

function Form({ start = "" }: { start?: string }) {
  const [code, setCode] = useState(start);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        sent(code);
      }}
    >
      <StockField value={code} onChange={setCode} />
      <b data-testid="code">{code}</b>
      <button disabled={!code}>Save</button>
    </form>
  );
}
const field = () => screen.getByRole("combobox", { name: "Stock" });
const code = () => screen.getByTestId("code").textContent;
const type = (value: string) => {
  fireEvent.focus(field());
  fireEvent.change(field(), { target: { value } });
};
const answered = () => act(async () => { await jest.advanceTimersByTimeAsync(200); });

beforeEach(() => {
  jest.useFakeTimers();
  sent.mockReset();
  mockFind.mockReset().mockResolvedValue([PLS, MIN]);
});
afterEach(() => jest.useRealTimers());

test("a company is found by its name, and its code is what the form gets", async () => {
  render(<Form />);
  type("minerals");
  expect(code()).toBe("");
  await answered();
  expect(screen.getAllByRole("option")).toHaveLength(2);
  fireEvent.click(screen.getAllByRole("option")[0]!);
  expect(code()).toBe("PLS");
  expect(field()).toHaveValue("PLS");
  expect(screen.queryByRole("listbox")).toBeNull();
  expect(screen.getByRole("status")).toHaveTextContent("Pilbara Minerals, 12.30% short now");
});

test("the keyboard moves and takes; Enter on an open list does not send the form", async () => {
  render(<Form />);
  type("min");
  await answered();
  fireEvent.keyDown(field(), { key: "ArrowDown" });
  expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
  expect(field()).toHaveAttribute("aria-activedescendant", screen.getAllByRole("option")[1]!.id);
  expect(fireEvent.keyDown(field(), { key: "Enter" })).toBe(false);
  expect(code()).toBe("MIN");
  // The list is shut: this one is the form's own.
  expect(fireEvent.keyDown(field(), { key: "Enter" })).toBe(true);
});

test("Enter before the answer takes the best match when it comes", async () => {
  render(<Form />);
  type("pilb");
  fireEvent.keyDown(field(), { key: "Enter" });
  expect(code()).toBe("");
  await answered();
  expect(code()).toBe("PLS");
});

test("a code typed in full counts without a press, and words that are no stock do not", async () => {
  render(<Form />);
  type("pls");
  await answered();
  expect(code()).toBe("PLS");
  type("pl");
  expect(code()).toBe("");
  await answered();
  expect(code()).toBe("");
  fireEvent.blur(field());
  expect(screen.getByRole("status")).toHaveTextContent("Choose a stock from the list.");
});

test("nothing found is said, and Escape shuts the list", async () => {
  render(<Form />);
  type("min");
  await answered();
  fireEvent.keyDown(field(), { key: "Escape" });
  expect(screen.queryByRole("listbox")).toBeNull();
  mockFind.mockResolvedValue([]);
  type("zzqq");
  await answered();
  expect(screen.getByRole("status")).toHaveTextContent("No stock matches “zzqq”");
});

test("when the search does not answer, a code typed in full still works", async () => {
  mockFind.mockRejectedValue(new Error("503"));
  render(<Form />);
  type("bhp");
  await answered();
  expect(code()).toBe("BHP");
  expect(screen.getByRole("status")).toHaveTextContent("The search did not answer");
});

test("a stock the page starts with is named, with no list over the form", async () => {
  render(<Form start="MIN" />);
  expect(field()).toHaveValue("MIN");
  await answered();
  expect(code()).toBe("MIN");
  expect(screen.getByRole("status")).toHaveTextContent("Mineral Resources");
  expect(screen.queryByRole("listbox")).toBeNull();
});

test("an answer to older words does not count", async () => {
  let late: (stocks: StockMatch[]) => void = () => undefined;
  mockFind.mockReturnValueOnce(new Promise((done) => (late = done)));
  render(<Form />);
  type("pls");
  await answered();
  type("");
  await act(async () => late([PLS]));
  expect(code()).toBe("");
  expect(mockFind.mock.calls[0]![1].aborted).toBe(true);
});
