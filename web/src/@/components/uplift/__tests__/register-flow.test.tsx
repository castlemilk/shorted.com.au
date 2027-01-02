import { fireEvent, render, screen, within } from "@testing-library/react";
import { upliftRegisterFlow } from "~/@/mocks/fixtures/uplift-register-flow";
import { interWidth } from "~/@/mocks/inter-widths";
import { RegisterFlow } from "../people/register-flow";

let wide = 1232;
beforeEach(() => {
  wide = 1232;
  jest.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => wide);
  jest
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockReturnValue({ measureText: (text: string) => ({ width: interWidth(text) }) } as unknown as RenderingContext);
});
afterEach(() => jest.restoreAllMocks());

const show = () =>
  render(<RegisterFlow data={upliftRegisterFlow} short={{ pct: 14.08, asOf: "2026-12-21" }} notices={{ total: 161, href: "/ownership/notices?stock=PLS" }} />);
const chart = () => within(screen.getByRole("group", { name: /^Flow chart/ }));

it("says how many separate stakes there are, and adds them up", () => {
  show();
  expect(screen.getByRole("heading", { name: "Ten holders, but only eight separate stakes" })).toBeInTheDocument();
  expect(screen.getByText("68.81%", { selector: "p" })).toBeInTheDocument();
  expect(screen.getByText("14.08%")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "All 161 notices" })).toHaveAttribute("href", "/ownership/notices?stock=PLS");
});

it("draws a holder that is counted with another, but not as a choice", () => {
  show();
  expect(chart().queryByRole("button", { name: /Mitsubishi/ })).not.toBeInTheDocument();
  expect(chart().getByText("Mitsubishi UFJ")).toBeInTheDocument();
  expect(screen.getByText("Already counted with First Sentier")).toBeInTheDocument();
});

it("narrows to a type, lists its holders, and steps back with Escape", () => {
  show();
  fireEvent.click(chart().getByRole("button", { name: "Index managers, 24.41%, 3 stakes" }));
  expect(screen.getByRole("heading", { name: "Index managers" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "State Street" })).toHaveAttribute("href", "/ownership/state-street");
  expect(screen.getByText("From 13.66%, 18 Dec 2026")).toBeInTheDocument();
  fireEvent.keyDown(chart().getByRole("button", { name: /^Index managers,/ }), { key: "Escape" });
  expect(screen.getByRole("heading", { name: "PLS Group" })).toBeInTheDocument();
});

it("shows two columns at a time on a phone", () => {
  wide = 288;
  show();
  expect(chart().queryByText("Added")).not.toBeInTheDocument();
  fireEvent.click(chart().getByRole("button", { name: /^Banks and brokers,/ }));
  expect(screen.getByRole("button", { name: "Holder" })).toHaveAttribute("aria-pressed", "true");
  expect(chart().getByText("Added")).toBeInTheDocument();
});
