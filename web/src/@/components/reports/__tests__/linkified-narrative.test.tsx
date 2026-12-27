import { render, screen } from "@testing-library/react";
import { LinkifiedNarrative } from "../linkified-narrative";

it("links a stock code with a digit in it, and no year or number", () => {
  render(<LinkifiedNarrative text="Shorts rose in BHP and S32 in 2026, by 10 points." citations={[]} validCodes={["BHP", "S32"]} />);
  expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/shorts/BHP", "/shorts/S32"]);
});
