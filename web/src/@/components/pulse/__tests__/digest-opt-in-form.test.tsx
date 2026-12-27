import { render, screen } from "@testing-library/react";
import { DigestOptInForm } from "../digest-opt-in-form";

// In a stock page's side column the box and the button are wider than the column together. A row
// that cannot wrap pushed the button past the page's edge, and the whole page scrolled sideways.
test("the button can go under the email box where the two do not fit side by side", () => {
  render(<DigestOptInForm source="stock" compact />);
  const button = screen.getByRole("button", { name: "Get Weekly Digest" });
  expect(button.parentElement).toHaveClass("sm:flex-row", "sm:flex-wrap");
});
