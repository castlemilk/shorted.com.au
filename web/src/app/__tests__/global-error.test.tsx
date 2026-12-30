/// <reference types="jest" />
import "@testing-library/jest-dom";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const report = jest.fn();
jest.mock("~/@/lib/analytics-events", () => ({
  reportFlaggrError: (...args: unknown[]) => report(...args),
}));
// A chunk that did not arrive: the module rejects, as webpack's import() does.
const gone = () => {
  throw Object.assign(new Error("Loading chunk 1 failed."), { name: "ChunkLoadError" });
};
jest.mock("~/@/components/chat/chat-sidebar", () => gone());
jest.mock("~/@/components/billing/past-due-banner", () => gone());

import GlobalError from "../global-error";
import { ChatSidebar } from "~/@/components/chat/chat-sidebar-loader";
import { PastDueBanner } from "~/@/components/billing/past-due-banner-loader";

beforeEach(() => {
  // React notes that <html> is not a child of the test's own <div>.
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

it("says what happened and offers a way on when the root layout fails", () => {
  const reset = jest.fn();
  render(<GlobalError error={new Error("boom")} reset={reset} />);
  expect(screen.getByRole("heading", { name: "Something went wrong" })).toBeVisible();
  expect(screen.getByRole("link", { name: "Go home" })).toHaveAttribute("href", "/");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(reset).toHaveBeenCalledTimes(1);
  expect(report).toHaveBeenCalledWith(expect.any(Error), {
    boundary: "global-error",
    digest: undefined,
  });
});

it("goes on without the chat and the billing banner when they do not download", async () => {
  const { container } = render(
    <>
      <PastDueBanner />
      <p>The page</p>
      <ChatSidebar />
    </>,
  );
  await waitFor(() => expect(container.innerHTML).toBe("<p>The page</p>"));
});
