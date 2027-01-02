import { fireEvent, render, screen, within } from "@testing-library/react";
import { upliftStatementYears } from "~/@/mocks/fixtures/uplift-statement-flow";
import { interWidth } from "~/@/mocks/inter-widths";
import { StatementFlow } from "../stock/statement-flow";

let wide = 1180;
beforeEach(() => {
  wide = 1180;
  jest.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => wide);
  jest
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockReturnValue({ measureText: (text: string) => ({ width: interWidth(text) }) } as unknown as RenderingContext);
});
afterEach(() => jest.restoreAllMocks());
const show = () => render(<StatementFlow company="PLS" years={upliftStatementYears} />);
const chart = () => within(screen.getByRole("group", { name: "Flow chart" }));

it("opens on the newest year, and turns to a year with a loss", () => {
  show();
  expect(screen.getByRole("heading", { name: "PLS kept 27 cents of every dollar of sales" })).toBeInTheDocument();
  expect(chart().queryAllByRole("button")).toHaveLength(0);
  fireEvent.click(screen.getByRole("button", { name: "FY25" }));
  expect(screen.getByRole("heading", { name: "PLS spent $1.25 for every dollar of sales" })).toBeInTheDocument();
  expect(chart().getByText("Loss for the year")).toBeInTheDocument();
  expect(within(screen.getByRole("list", { name: "Key" })).getByText("Loss")).toBeInTheDocument();
});

it.each([1180, 358])("names the same amounts at %ipx", (width) => {
  wide = width;
  show();
  for (const figure of ["$1.93B", "$881M", "$1.05B", "$433M", "$446M", "$435M", "$879M", "$526M", "$268M", "$85M"]) expect(chart().getByText(figure)).toBeInTheDocument();
});

it("gives every year as a table, each cost with a minus", () => {
  show();
  const table = screen.getByRole("table", { hidden: true });
  expect(within(table).getByRole("row", { name: /^Cost of sales/, hidden: true })).toHaveTextContent("Cost of sales−$437M−$1.05B");
  expect(within(table).getByRole("row", { name: /^Net profit or loss/, hidden: true })).toHaveTextContent("−$196M$526M");
});
