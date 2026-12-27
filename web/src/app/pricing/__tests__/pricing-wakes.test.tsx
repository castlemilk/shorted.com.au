import "@testing-library/jest-dom";
import { act } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server.node";
import { PricingContent } from "../pricing-content";

let visitor: { data: unknown; status: string };
let plan: { isPremium: boolean; isLoading: boolean };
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
