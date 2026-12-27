/**
 * @jest-environment jsdom
 */
import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";
import UpliftError from "../error";
import WeeklyReportError from "../(pages)/reports/weekly/[slug]/error";

const mockRefresh = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
jest.mock("~/@/lib/analytics-events", () => ({ reportFlaggrError: jest.fn() }));

// `reset` alone draws the failed answer again, so the button seemed to do nothing.
test.each([
  ["a page", UpliftError],
  ["a report", WeeklyReportError],
])("Try again on %s that failed asks the server again", (_name, Failed) => {
  jest.spyOn(console, "error").mockImplementation(() => undefined);
  mockRefresh.mockClear();
  const reset = jest.fn();
  render(<Failed error={new Error("unavailable")} reset={reset} />);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  expect(reset).toHaveBeenCalledTimes(1);
});
