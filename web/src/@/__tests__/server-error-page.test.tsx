import { render, screen } from "@testing-library/react";
import ServerErrorPage, { config } from "../../pages/500";

jest.mock("next/head", () => ({ __esModule: true, default: () => null }));

// The page of an outage: it must not need a script, a stylesheet or a font.
it("says what happened and offers the same page again and the home page, without scripts", () => {
  render(<ServerErrorPage />);
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("This page did not load");
  expect(screen.getByText("Try again")).toHaveAttribute("href", "");
  expect(screen.getByRole("link", { name: "Go to the home page" })).toHaveAttribute("href", "/");
  expect(config.unstable_runtimeJS).toBe(false);
});
