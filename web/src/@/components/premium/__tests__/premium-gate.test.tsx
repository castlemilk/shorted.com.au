import { fireEvent, render, screen } from "@testing-library/react";
import { PremiumGate } from "../premium-gate";

const retry = jest.fn();
let mockPlan: Record<string, unknown>;
jest.mock("~/@/hooks/use-subscription", () => ({ useSubscription: () => mockPlan }));
jest.mock("next-auth/react", () => ({ useSession: () => ({ data: { user: { id: "u1" } }, status: "authenticated" }) }));
jest.mock("~/@/lib/uplift/use-public-pathname", () => ({ usePublicPathname: () => "/chat" }));
jest.mock("~/@/hooks/use-pricing-context", () => ({
  usePricingContext: () => ({ loaded: true, annualAvailable: { premium: false } }),
}));
jest.mock("~/@/lib/funnel/funnel-analytics", () => ({
  trackCheckoutStart: jest.fn(),
  trackGateCtaClick: jest.fn(),
  trackGateHit: jest.fn(),
}));

const gate = () => render(<PremiumGate feature="AI Chat" variant="card">the chat</PremiumGate>);

test("a member whose plan could not be read is not asked to buy it", () => {
  mockPlan = { isPremium: false, isLoading: false, failed: true, retry };
  gate();
  expect(screen.getByRole("alert")).toHaveTextContent("We could not check your plan");
  expect(screen.queryByText(/upgrade/i)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalled();
});

test("a member with no plan is offered one", () => {
  mockPlan = { isPremium: false, isLoading: false, failed: false, retry };
  gate();
  expect(screen.getByText("Upgrade to Premium")).toBeInTheDocument();
});
