import "@testing-library/jest-dom";
import type { ReactElement } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { PRICING_COMPARISON } from "~/app/pricing/pricing-copy";
import { PLANS } from "~/@/config/pricing";

let mockParams = new URLSearchParams();
let mockSession: { user: { id: string } } | null = null;
let mockPremium = false;
const mockApprove = jest.fn();
const mockDeny = jest.fn();
const mockSignIn = jest.fn();
const mockPassword = jest.fn();
const mockReplace = jest.fn();
const mockContext = {
  annualAvailable: { premium: true, apiAccess: true },
  countryCode: null,
  localCurrency: null,
  pppOffer: null,
  loaded: true,
};

const mockRouter = { replace: mockReplace, refresh: jest.fn(), push: jest.fn() };
jest.mock("next/navigation", () => ({
  useSearchParams: () => mockParams,
  useRouter: () => mockRouter,
  usePathname: () => "/",
}));
jest.mock("next-auth/react", () => ({
  getProviders: jest.fn(async () => ({ credentials: {} })),
  signIn: (...args: unknown[]) => mockSignIn(...args) as unknown,
  useSession: () => ({ data: mockSession, status: mockSession ? "authenticated" : "unauthenticated" }),
}));
jest.mock("~/@/hooks/use-subscription", () => ({
  useSubscription: () => ({ isPremium: mockPremium, isLoading: false }),
}));
jest.mock("~/@/hooks/use-pricing-context", () => ({ usePricingContext: () => mockContext }));
jest.mock("@/hooks/use-auth-preconnect", () => ({ useAuthPreconnect: jest.fn() }));
jest.mock("@/lib/firebase-client", () => ({ auth: { currentUser: null } }));
jest.mock("@/lib/firebase-sign-in", () => ({
  restoreFirebaseUser: () => Promise.resolve(null),
  signInWithGoogle: jest.fn(),
}));
jest.mock("@/lib/auth-session", () => ({ clearFirebaseSession: jest.fn() }));
jest.mock("firebase/auth", () => ({
  signInWithEmailAndPassword: (...args: unknown[]) => mockPassword(...args) as unknown,
  getAdditionalUserInfo: jest.fn(),
}));
jest.mock("~/app/oauth/authorize/actions", () => ({
  approveAuthorization: (...args: unknown[]) => mockApprove(...args) as unknown,
  denyAuthorization: (...args: unknown[]) => mockDeny(...args) as unknown,
}));

import { Consent } from "../accounts/consent";
import { PricingPlans } from "../accounts/pricing-plans";
import { SignInCaption, SignInForm } from "../accounts/sign-in-form";
import { Unsubscribe } from "../accounts/unsubscribe";

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  mockParams = new URLSearchParams();
  mockSession = null;
  mockPremium = false;
});

/** Hydrates the server's HTML as a browser would and returns what React complained of. */
async function hydrationErrors(page: ReactElement): Promise<unknown[]> {
  const log = jest.spyOn(console, "error").mockImplementation(() => undefined);
  const host = document.createElement("div");
  host.innerHTML = renderToString(page);
  document.body.append(host);
  const errors: unknown[] = [];
  await act(async () => {
    hydrateRoot(host, page, { onRecoverableError: (error) => errors.push(error) });
    await Promise.resolve();
  });
  errors.push(...log.mock.calls.map(([message]) => message as unknown));
  log.mockRestore();
  host.remove();
  return errors;
}

describe("the plans", () => {
  it("hydrate without a mismatch", async () => {
    expect(await hydrationErrors(<PricingPlans />)).toEqual([]);
  });

  it("list every feature of every plan and sell the annual price first", () => {
    render(<PricingPlans />);
    for (const plan of Object.values(PLANS)) {
      const card = screen.getByRole("heading", { name: plan.name }).closest("section")!;
      for (const line of plan.features) expect(within(card).getByText(line)).toBeInTheDocument();
    }
    expect(screen.getByRole("link", { name: "Sign up and save 25%" })).toHaveAttribute(
      "href",
      `/signup?callbackUrl=${encodeURIComponent("/pricing?checkout=1&interval=year")}`,
    );
    fireEvent.click(screen.getByRole("button", { name: "Monthly" }));
    expect(screen.getByRole("link", { name: "Sign up and upgrade" })).toHaveAttribute(
      "href",
      `/signup?callbackUrl=${encodeURIComponent("/pricing?checkout=1&interval=month")}`,
    );
  });

  it("send a member to the portal, not to another checkout", () => {
    mockSession = { user: { id: "u1" } };
    mockPremium = true;
    render(<PricingPlans />);
    expect(screen.getByRole("button", { name: "Manage subscription" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: /upgrade/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Current plan" })).toBeNull();
  });

  it.each([
    ["Failed to create portal session", true, "Manage subscription", /billing page did not open/],
    ["Premium pricing is not configured", false, /^Upgrade annual/, /nothing was charged/],
  ])("say %s in words for the customer", async (error, premium, button, words) => {
    mockSession = { user: { id: "u1" } };
    mockPremium = premium;
    const real = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: () => Promise.resolve({ error }),
    }) as typeof fetch;
    render(<PricingPlans />);
    fireEvent.click(screen.getByRole("button", { name: button }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(words);
    expect(alert).toHaveTextContent("Try again in a moment.");
    expect(alert).not.toHaveTextContent(error);
    global.fetch = real;
  });

  it("pass on the sentence a refused checkout comes with", async () => {
    mockSession = { user: { id: "u1" } };
    const message = "You already have a subscription.";
    const real = global.fetch;
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: () => Promise.resolve({ error: "x", message }),
    }) as typeof fetch;
    render(<PricingPlans />);
    fireEvent.click(screen.getByRole("button", { name: /^Upgrade annual/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    global.fetch = real;
  });

  it("have a comparison with each capability named once", () => {
    expect(new Set(PRICING_COMPARISON.map(({ capability }) => capability)).size).toBe(
      PRICING_COMPARISON.length,
    );
  });
});

describe("the sign-in form", () => {
  it("signs in with what the fields hold", async () => {
    mockParams = new URLSearchParams({ callbackUrl: "/portfolio" });
    mockPassword.mockResolvedValue({
      user: { email: "a@example.com", getIdToken: () => Promise.resolve("token") },
    });
    mockSignIn.mockResolvedValue({ ok: true });
    render(<SignInForm />);
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@example.com" } });
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "secret1" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/portfolio"));
    expect(mockSignIn).toHaveBeenCalledWith(
      "credentials",
      expect.objectContaining({ idToken: "token", callbackUrl: "/portfolio", redirect: false }),
    );
  });

  it("tells someone connecting an app where they are, and a lookalike address nothing", async () => {
    const page = (
      <>
        <SignInForm />
        <SignInCaption>the report</SignInCaption>
      </>
    );
    mockParams = new URLSearchParams({ callbackUrl: "/oauth/authorize?client_id=abc" });
    const { unmount } = render(page);
    expect(await screen.findByRole("heading", { name: "Sign in to continue" })).toBeInTheDocument();
    expect(screen.getByText(/Nothing is granted until you approve it/)).toBeInTheDocument();
    expect(screen.queryByText("the report")).toBeNull();
    unmount();

    mockParams = new URLSearchParams({ callbackUrl: "/oauth/authorize-evil?client_id=abc" });
    render(page);
    expect(await screen.findByRole("heading", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.getByText("the report")).toBeInTheDocument();
  });
});

describe("the consent screen", () => {
  const request = {
    clientId: "client-abc",
    redirectUri: "http://127.0.0.1:51763/callback",
    codeChallenge: "challenge",
    codeChallengeMethod: "S256",
    resource: "https://api.test/mcp",
    scope: "",
    state: "opaque",
  };
  const consent = (...scopes: string[]) => (
    <Consent
      request={request}
      userEmail="a@example.test"
      described={{
        ok: true,
        details: {
          issuer: "https://api.test",
          clientId: "client-abc",
          clientName: "Claude Desktop",
          redirectUri: request.redirectUri,
          scope: scopes.join(" "),
          scopes: scopes.map((scope) => ({ scope, description: `Does ${scope}` })),
        },
      }}
    />
  );

  it("names the app, every scope and the destination, which is not a link", () => {
    render(consent("shorts:read", "alerts:write"));
    expect(
      screen.getByRole("heading", { name: "Claude Desktop wants to access your Shorted data" }),
    ).toBeInTheDocument();
    expect(screen.getByText("shorts:read")).toBeInTheDocument();
    expect(screen.getByText("alerts:write")).toBeInTheDocument();
    expect(screen.getByText(request.redirectUri)).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByText(/^Read-only/)).toBeNull();
    expect(mockApprove).not.toHaveBeenCalled();
  });

  it("warns of personal data once, and of write access as well when both are asked for", () => {
    const { rerender } = render(consent("users:read", "jobs:read"));
    expect(screen.getAllByRole("alert")).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent(/personal data/);
    rerender(consent("users:read", "news:publish"));
    expect(screen.getAllByRole("alert").map(({ textContent }) => textContent)).toEqual([
      expect.stringContaining("personal data"),
      expect.stringContaining("write access"),
    ]);
  });

  it("says why an approval failed and lets the visitor decide again", async () => {
    mockApprove.mockResolvedValue({ ok: false, error: "x", description: "The request expired." });
    render(consent("shorts:read"));
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The request expired.");
    expect(mockApprove).toHaveBeenCalledWith(request);
    expect(screen.getByRole("button", { name: "Approve" })).toBeEnabled();
  });

  it("shows the way back after a refusal", async () => {
    jest.useFakeTimers();
    mockDeny.mockResolvedValue({ ok: true, redirectTo: "http://127.0.0.1:51763/callback?error=x" });
    render(consent("shorts:read"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByRole("heading", { name: "Request cancelled" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Continue to Claude Desktop" })).toHaveAttribute(
      "href",
      "http://127.0.0.1:51763/callback?error=x",
    );
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it("offers no decision on a request the server refused", () => {
    render(
      <Consent
        request={request}
        userEmail={null}
        described={{ ok: false, error: "invalid_client", description: "Unknown client." }}
      />,
    );
    // Said in words first. The code is there to quote and nothing more.
    expect(screen.getByText(/We don’t recognise the application/)).toBeInTheDocument();
    expect(screen.getByText(/^If you ask for help, quote/)).toHaveTextContent(
      "invalid_client: Unknown client.",
    );
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("unsubscribing", () => {
  it("sends nothing until the button is pressed", async () => {
    const post = jest.fn().mockResolvedValue({ ok: true });
    const real = global.fetch;
    global.fetch = post as typeof fetch;
    render(<Unsubscribe token="a b" />);
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Unsubscribe me" }));
    expect(await screen.findByRole("heading", { name: "You've been unsubscribed" })).toBeInTheDocument();
    expect(post).toHaveBeenCalledWith("/api/unsubscribe?t=a%20b", { method: "POST" });
    global.fetch = real;
  });
});
