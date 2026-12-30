/// <reference types="jest" />
import "@testing-library/jest-dom";
import { fireEvent, render, screen } from "@testing-library/react";

const push = jest.fn();
jest.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

jest.mock("~/@/lib/utils", () => jest.requireActual("~/@/lib/utils"));

import { SignIn } from "../sign-in";

/** Presses Sign in on the page at `path`; answers the address it goes to. */
function pressOn(path: string): string {
  window.history.pushState(null, "", path);
  render(<SignIn />);
  const link = screen.getByRole("link", { name: "Sign in" });
  // Nothing to send to the server: the page at /api/auth/signin answers no action.
  expect(link).toHaveAttribute("href", "/signin");
  expect(link.closest("form")).toBeNull();
  fireEvent.click(link);
  return (push.mock.calls[0] as [string])[0];
}

describe("Sign in", () => {
  beforeEach(() => push.mockClear());

  it("brings the visitor back to the page they were on", () => {
    expect(pressOn("/shorts/BHP?period=1y")).toBe(
      "/signin?callbackUrl=%2Fshorts%2FBHP%3Fperiod%3D1y",
    );
  });

  it("names no page to come back to from the home page", () => {
    expect(pressOn("/")).toBe("/signin");
  });

  it.each(["/signin", "/signup", "/api/auth/signin"])(
    "keeps where the visitor was going when pressed on %s",
    (path) => {
      expect(pressOn(`${path}?callbackUrl=%2Fportfolio`)).toBe(
        "/signin?callbackUrl=%2Fportfolio",
      );
    },
  );

  it("never comes back to a sign-in page, or to another site", () => {
    expect(pressOn("/signin")).toBe("/signin");
    push.mockClear();
    document.body.innerHTML = "";
    expect(pressOn("/signin?callbackUrl=https%3A%2F%2Fevil.example%2Fa")).toBe("/signin");
  });
});
