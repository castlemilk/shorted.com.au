import "@testing-library/jest-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server.node";
import { PricingPlans } from "~/@/components/uplift/accounts/pricing-plans";
import { PricingContent } from "../pricing-content";

let visitor: { data: unknown; status: string };
let plan: { isPremium: boolean; isLoading: boolean; failed?: boolean; retry?: () => void };
jest.mock("next-auth/react", () => ({ useSession: () => visitor }));
jest.mock("~/@/hooks/use-subscription", () => ({ useSubscription: () => plan }));
jest.mock("~/@/hooks/use-pricing-context", () => ({
  usePricingContext: () => ({ loaded: false, annualAvailable: { premium: false } }),
}));
jest.mock("~/@/lib/funnel/funnel-analytics", () => ({
  trackCheckoutStart: jest.fn(),
  trackPricingIntervalToggle: jest.fn(),
  trackPricingPppCopy: jest.fn(),
  trackPricingView: jest.fn(),
}));

// The session answered before React had taken the page over, and React threw the HTML away (#418).
test("a member whose session is already known gets the page's own HTML, then their plan", async () => {
  visitor = { data: null, status: "loading" };
  plan = { isPremium: false, isLoading: true };
  const page = document.createElement("div");
  page.innerHTML = renderToString(<PricingContent />);
  document.body.append(page);

  visitor = { data: { user: { id: "sam", email: "sam@example.test" } }, status: "authenticated" };
  plan = { isPremium: true, isLoading: false };
  const thrownAway: unknown[] = [];
  await act(async () => {
    hydrateRoot(page, <PricingContent />, { onRecoverableError: (error) => thrownAway.push(error) });
  });
  expect(thrownAway).toEqual([]);
  expect(page).toHaveTextContent("Manage Subscription");
});

// A member who pays was told that Free is their plan, and was offered the one they have.
test.each([
  ["today's look", PricingContent],
  ["the new look", PricingPlans],
])("in %s, a member whose plan could not be read is sold nothing", async (_, Plans) => {
  const retry = jest.fn();
  visitor = { data: { user: { id: "sam", email: "sam@example.test" } }, status: "authenticated" };
  plan = { isPremium: false, isLoading: false, failed: true, retry };
  render(<Plans />);
  expect(await screen.findByRole("alert")).toHaveTextContent("We could not check your plan");
  expect(screen.queryByText(/current plan/i)).toBeNull();
  expect(screen.queryByRole("button", { name: /upgrade/i })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalled();
});
