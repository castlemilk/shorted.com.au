import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { DEMO_AI_BRIEFS, DEMO_DIVERGENCE_FEED } from "~/@/data/features-showcase-demo";
import { FeaturesShowcaseClient } from "../features-showcase-client";

jest.mock("~/@/components/pulse/digest-opt-in-lazy", () => ({
  DigestOptInFormLazy: () => null,
}));

test("every tile says that its figures are examples, and none names another product", () => {
  const { container } = render(<FeaturesShowcaseClient />);
  const tiles = screen.getAllByRole("article");
  expect(tiles).toHaveLength(8);
  for (const tile of tiles) expect(tile).toHaveTextContent(/Example (figures|filings|briefs|alerts)/);
  expect(container).not.toHaveTextContent(/paprika|\blive\b/i);
  expect(container.innerHTML).not.toMatch(/aria-label="[^"]*paprika/i);
});

test("the made-up filings name no real holder", () => {
  const text = JSON.stringify([DEMO_DIVERGENCE_FEED, DEMO_AI_BRIEFS]);
  expect(text).not.toMatch(/Paradice|Hancock|Paprika/);
});
