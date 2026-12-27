import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { PLANS } from "~/@/config/pricing";

/**
 * The success page describes the plan that was bought. It once greeted every
 * customer with "Welcome to Premium!" and a fixed Premium list, so an API
 * Access customer was told they had AI chat and alerts.
 */

const mockSubscription = jest.fn();
jest.mock("~/app/actions/subscription", () => ({
  getSubscriptionStatus: () => mockSubscription(),
}));

jest.mock("~/styles/uplift/accounts.css", () => ({}));

let mockUser: { id: string } | null = { id: "u1" };
jest.mock("~/server/auth", () => ({
  auth: () => Promise.resolve(mockUser && { user: mockUser }),
}));

jest.mock("../verify-email-notice", () => ({
  VerifyEmailNotice: () => <div data-testid="verify-email-notice" />,
}));

import UpliftSuccessPage from "~/app/uplift/(pages)/subscribe/success/page";
import SubscribeSuccessPage from "../page";

const FREE = { tier: "free", hasActiveSubscription: false };

/** The page's Suspense child is an async server component, so it is awaited and rendered directly. */
async function renderPage(
  params: Record<string, string | string[] | undefined>,
  Page: typeof SubscribeSuccessPage = SubscribeSuccessPage,
) {
  const page = Page({ searchParams: Promise.resolve(params) });
  // The uplift's has a <main> around it.
  const shell = page.type === "main" ? (page.props as { children: typeof page }).children : page;
  const child = (shell.props as { children: { type: (props: unknown) => Promise<React.ReactElement>; props: unknown } })
    .children;
  return render(await child.type(child.props));
}

beforeEach(() => {
  mockUser = { id: "u1" };
  mockSubscription.mockReset();
  mockSubscription.mockResolvedValue(FREE);
});

describe("/subscribe/success", () => {
  it("shows an API Access buyer the API Access list, and none of Premium's", async () => {
    mockSubscription.mockResolvedValue({ tier: "api_access", hasActiveSubscription: true });
    await renderPage({ tier: "api_access", session_id: "cs_test_1" });

    expect(screen.getByRole("heading", { name: "API Access is active" })).toBeInTheDocument();
    for (const line of PLANS.apiAccess.features) {
      expect(screen.getByText(line)).toBeInTheDocument();
    }
    const list = screen.getByTestId("success-plan-features").textContent ?? "";
    expect(list).not.toMatch(/^AI chat|alerts by email|MCP/im);
    expect(screen.queryByText(/welcome to premium/i)).not.toBeInTheDocument();
    // Alert emails are not part of API Access, so it is not asked to verify for them.
    expect(screen.queryByTestId("verify-email-notice")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /create your api token/i })).toHaveAttribute(
      "href",
      "/docs/api#authentication",
    );
  });

  it("shows a Premium buyer the Premium list", async () => {
    mockSubscription.mockResolvedValue({ tier: "premium", hasActiveSubscription: true });
    await renderPage({ tier: "premium" });

    expect(screen.getByRole("heading", { name: "Premium is active" })).toBeInTheDocument();
    for (const line of PLANS.premium.features.filter((l) => l !== "Everything in Free")) {
      expect(screen.getByText(line)).toBeInTheDocument();
    }
    expect(screen.getByTestId("verify-email-notice")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /set up an alert/i })).toHaveAttribute("href", "/alerts");
  });

  it("does not say a plan is active on the strength of the address", async () => {
    await renderPage({ tier: "api_access" });

    expect(screen.getByRole("heading", { name: "Thanks for subscribing to API Access" })).toBeInTheDocument();
    expect(screen.getByText(/Stripe is confirming your payment/)).toBeInTheDocument();
    expect(screen.queryByText(/is active/i)).not.toBeInTheDocument();
  });

  it("describes the plan the account holds when the address names another", async () => {
    mockSubscription.mockResolvedValue({ tier: "api_access", hasActiveSubscription: true });
    await renderPage({ tier: "premium" });

    expect(screen.getByRole("heading", { name: "API Access is active" })).toBeInTheDocument();
    expect(screen.queryByText(/^AI chat/)).not.toBeInTheDocument();
  });

  it("lists nothing when there is no plan to describe", async () => {
    await renderPage({ tier: "enterprise<script>" });

    expect(screen.getByRole("heading", { name: "Checkout complete" })).toBeInTheDocument();
    expect(screen.queryByTestId("success-plan-features")).not.toBeInTheDocument();
    expect(screen.queryByText(/renews each month/i)).not.toBeInTheDocument();
  });

  it.each([
    ["today's look", SubscribeSuccessPage],
    ["the uplift", UpliftSuccessPage],
  ])("claims no purchase for a visitor who is signed out, in %s", async (_, Page) => {
    mockUser = null;
    await renderPage({ tier: "premium" }, Page);
    expect(screen.getByRole("heading", { level: Page === UpliftSuccessPage ? 1 : undefined, name: "Sign in to see your plan" })).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/checkout complete|thanks for subscribing|renews/i);
    expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
      "href",
      "/signin?callbackUrl=%2Fpricing",
    );
  });

  it("falls back to the address when the subscription cannot be read", async () => {
    mockSubscription.mockResolvedValue({ tier: "free", hasActiveSubscription: false, lookupFailed: true });
    await renderPage({ tier: "premium" });
    expect(screen.getByRole("heading", { name: "Thanks for subscribing to Premium" })).toBeInTheDocument();

    mockSubscription.mockRejectedValue(new Error("auth unavailable"));
    document.body.innerHTML = "";
    await renderPage({ tier: "premium" });
    expect(screen.getByRole("heading", { name: "Thanks for subscribing to Premium" })).toBeInTheDocument();
  });
});
