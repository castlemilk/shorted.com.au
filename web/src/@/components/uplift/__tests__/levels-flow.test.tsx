import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { upliftShortLevels } from "~/@/mocks/fixtures/uplift-short-levels";
import { interWidth } from "~/@/mocks/inter-widths";
import { LevelsFlow } from "../positions/levels-flow";

let wide = 1232;
beforeEach(() => {
  wide = 1232;
  jest.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => wide);
  jest
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockReturnValue({ measureText: (text: string) => ({ width: interWidth(text) }) } as unknown as RenderingContext);
});
afterEach(() => jest.restoreAllMocks());
const chart = () => within(screen.getByRole("group", { name: /^Flow chart/ }));
/** The level's box on one side: 0 then, 1 now. */
const level = (name: string, side: number) => chart().getAllByRole("button", { name: new RegExp(`^${name}`) }).find((box) => box.dataset.box!.startsWith(`${side}|`))!;

it("opens on who is new above 10%, with the largest move first", () => {
  render(<LevelsFlow data={upliftShortLevels} />);
  expect(screen.getByRole("heading", { name: "Half the companies above 10% weren’t there three months ago" })).toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "New above 10%" })).toBeInTheDocument();
  const [first] = screen.getAllByRole("listitem").filter((item) => within(item).queryByRole("link"));
  expect(first).toHaveTextContent("Liontown+9.5914.53%");
  expect(within(first!).getByRole("link")).toHaveAttribute("href", "/shorts/LTR");
});

it("lists who moved between two levels, and steps back with Escape", () => {
  render(<LevelsFlow data={upliftShortLevels} />);
  fireEvent.click(level("7.5 to 10%", 0));
  expect(screen.getByRole("heading", { name: "7.5 to 10% on 11 Sep" })).toBeInTheDocument();
  fireEvent.click(level("10% or more", 1));
  expect(screen.getByRole("heading", { name: "7.5 to 10%, now 10% or more" })).toBeInTheDocument();
  expect(screen.getByText("7 companies, change since 11 Sep")).toBeInTheDocument();
  fireEvent.keyDown(level("10% or more", 1), { key: "Escape" });
  expect(screen.getByRole("heading", { name: "7.5 to 10% on 11 Sep" })).toBeInTheDocument();
});

it("changes the period, and dates it with the year where that is another", () => {
  render(<LevelsFlow data={upliftShortLevels} />);
  fireEvent.click(screen.getByRole("button", { name: "1Y" }));
  expect(screen.getByText("11 Dec 2025")).toBeInTheDocument();
  expect(screen.getByText(/No figure: not in the earlier report/)).toBeInTheDocument();
});

it("gives the chosen companies as a table, with no change where the shares changed", () => {
  wide = 358;
  render(<LevelsFlow data={upliftShortLevels} />);
  fireEvent.click(screen.getByRole("button", { name: "6M" }));
  const table = screen.getByText("The companies as a table").closest("details")!;
  act(() => {
    table.open = true;
    fireEvent(table, new Event("toggle"));
  });
  expect(within(table).getAllByRole("row")).toHaveLength(upliftShortLevels.rows.length + 1);
  const odd = upliftShortLevels.rows.find(({ then }) => then[2]!.pct !== null && !then[2]!.like)!;
  expect(within(table).getByRole("row", { name: new RegExp(`^${odd.name} `) })).toHaveTextContent(/–$/);
});

/** What a button needs on a 320px phone, from flow.css: its words and 8px at each side. */
it("keeps every switch inside a 320px phone", () => {
  const needs = (labels: string[], equal = false) => {
    const widths = labels.map((label) => interWidth(label, 14) + 16);
    return (equal ? Math.max(...widths) * labels.length : widths.reduce((sum, one) => sum + one, 0)) + 2 * (labels.length - 1) + 8;
  };
  expect(needs(["1M", "3M", "6M", "1Y"])).toBeLessThanOrEqual(288);
  expect(needs(["FY23", "FY24", "FY25", "FY26"])).toBeLessThanOrEqual(288);
  expect(needs(["Type", "Holder", "Move"], true)).toBeLessThanOrEqual(288);
});
