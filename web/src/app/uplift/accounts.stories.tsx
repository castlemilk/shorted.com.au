import type { ComponentProps, ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SessionProvider } from "next-auth/react";
import { expect, fn, userEvent, within } from "storybook/test";
import { AuthCaption, AuthFrame } from "~/@/components/uplift/accounts/auth-frame";
import { Bought, VerifyEmail } from "~/@/components/uplift/accounts/bought";
import { ConsentView } from "~/@/components/uplift/accounts/consent-view";
import { SignInForm } from "~/@/components/uplift/accounts/sign-in-form";
import { Unsubscribe } from "~/@/components/uplift/accounts/unsubscribe";
import { Welcome } from "~/@/components/uplift/accounts/welcome";
import { PLANS } from "~/@/config/pricing";
import { REMEMBERED_LOGIN_KEY, rememberLogin } from "~/@/lib/remembered-login";
import RedrawnLayout from "./(pages)/layout";
import PricingPage from "./(pages)/pricing/page";
import SignUpPage from "./(pages)/signup/page";
import UpliftLayout from "./layout";
import "~/styles/uplift/accounts.css";
import { figures, settled } from "./_story-frame";

/**
 * Plans, sign-in, connecting an app and the pages a payment or an email leads to. Prices and plan
 * lists are the site's own (config/pricing.ts). The people, the app and its request are made up;
 * the line beside the sign-in form is of the ASIC report of 16 December 2026.
 */
const meta: Meta = {
  title: "Uplift/Accounts",
  parameters: {
    layout: "fullscreen",
    nextjs: { appDirectory: true, navigation: { pathname: "/pricing", segments: ["pricing"] } },
  },
  decorators: [
    (Story) => (
      <SessionProvider session={null} refetchOnWindowFocus={false}>
        <div className={figures.variable}>
          <UpliftLayout>
            <RedrawnLayout>
              <Story />
            </RedrawnLayout>
          </UpliftLayout>
        </div>
      </SessionProvider>
    ),
  ],
  play: ({ canvasElement }) => settled(canvasElement.ownerDocument),
};
export default meta;
type Story = StoryObj;

/** Set before the theme provider mounts, and put back after. */
const inDark = () => {
  localStorage.setItem("theme", "dark");
  return () => localStorage.removeItem("theme");
};

const Page = ({ children, className = "" }: { children: ReactNode; className?: string }) => (
  <main id="content" className={`sh-page sh-page--flat ${className}`}>
    {children}
  </main>
);

/* Pricing, with the yearly prices on sale. */
const withYearly = () => {
  const real = window.fetch;
  window.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    return url.includes("/api/pricing/context")
      ? Promise.resolve(Response.json({ annualAvailable: { premium: true, apiAccess: true } }))
      : real(input, init);
  };
  return () => {
    window.fetch = real;
  };
};
const priced: Story["play"] = async ({ canvasElement }) => {
  await within(canvasElement).findByRole("link", { name: "Sign up and save 25%" });
  await settled(canvasElement.ownerDocument);
};
const Pricing = () => <PricingPage />;
export const PricingLight: Story = { render: Pricing, beforeEach: withYearly, play: priced };
export const PricingDark: Story = {
  render: Pricing,
  beforeEach: () => {
    const undo = [inDark(), withYearly()];
    return () => undo.forEach((put) => put());
  },
  play: priced,
};
export const PricingMonthly: Story = {
  render: Pricing,
  tags: ["no-visual"],
  beforeEach: withYearly,
  play: async (context) => {
    await priced(context);
    const page = within(context.canvasElement);
    await userEvent.click(page.getByRole("button", { name: "Monthly" }));
    await expect(page.getByText("Cancel anytime. Secure payment via Stripe.")).toBeVisible();
    await expect(page.getByText(/^Switch to annual billing to save/)).toBeVisible();
  },
};

/* Sign in and sign up. */
const SignIn = () => (
  <AuthFrame
    art="reports"
    caption={
      <AuthCaption
        kicker="ASIC report, 16 Dec 2026"
        title="Lynas Rare Earths is the most shorted stock on the ASX, at 17.17%."
      >
        It was 15.00% on 18 Nov.
      </AuthCaption>
    }
  >
    <SignInForm />
  </AuthFrame>
);
export const SignInLight: Story = { render: SignIn };
export const SignInDark: Story = { render: SignIn, beforeEach: inDark };
export const SignInReturning: Story = {
  render: SignIn,
  beforeEach: () => {
    rememberLogin({ email: "sam@example.com", name: "Sam Example", method: "google" });
    return () => localStorage.removeItem(REMEMBERED_LOGIN_KEY);
  },
  play: async ({ canvasElement }) => {
    await within(canvasElement).findByRole("button", { name: "Continue as Sam" });
    await settled(canvasElement.ownerDocument);
  },
};
export const SignInShowsPassword: Story = {
  render: SignIn,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const password = page.getByLabelText("Password");
    await userEvent.type(password, "made-up");
    await userEvent.click(page.getByRole("button", { name: "Show password" }));
    await expect(password).toHaveAttribute("type", "text");
  },
};
/** The address says "reset=1". */
const resetting = {
  nextjs: { navigation: { pathname: "/signin", segments: ["signin"], query: { reset: "1" } } },
};
export const ResetPassword: Story = { render: SignIn, parameters: resetting };
const SignUp = () => <SignUpPage />;
export const SignUpLight: Story = { render: SignUp };
export const SignUpDark: Story = { render: SignUp, beforeEach: inDark };

/* Connecting an app. */
type ConsentProps = ComponentProps<typeof ConsentView>;
const asking: ConsentProps = {
  userEmail: "sam@example.com",
  pending: null,
  failure: null,
  handoff: null,
  decide: fn(),
  described: {
    ok: true,
    details: {
      issuer: "https://api.example.com",
      clientId: "made-up-client",
      clientName: "Claude",
      redirectUri: "http://127.0.0.1:51763/callback",
      scope: "shorts:read housing:read alerts:write",
      // The authorization server's own words (services/shorts/internal/oauth/consent.go).
      scopes: [
        {
          scope: "shorts:read",
          description: "Read ASX short-selling positions, stock details and market data",
        },
        {
          scope: "housing:read",
          description: "Read Australian house prices, suburb statistics and price drops",
        },
        {
          scope: "alerts:write",
          description:
            "Create, pause, resume and delete own short-interest alerts, and read their history; creating or resuming one needs Premium",
        },
      ],
    },
  },
};
const consent = (over: Partial<ConsentProps> = {}) =>
  function Consent() {
    return (
      <Page className="sh-consent">
        <ConsentView {...asking} {...over} />
      </Page>
    );
  };
const back = "http://127.0.0.1:51763/callback?code=made-up";
export const ConsentLight: Story = { render: consent() };
export const ConsentDark: Story = { render: consent(), beforeEach: inDark };
export const ConsentApproved: Story = {
  render: consent({ handoff: { decision: "approve", url: back } }),
  tags: ["no-visual"],
};
export const ConsentCancelled: Story = {
  render: consent({ handoff: { decision: "deny", url: back } }),
  tags: ["no-visual"],
};
export const ConsentNotPossible: Story = {
  render: consent({
    described: { ok: false, error: "invalid_client", description: "This client is not registered." },
  }),
  tags: ["no-visual"],
};

/* After a purchase, and a new account. */
const Success = () => (
  <Page>
    <Bought
      title="Premium is active"
      description="Your Shorted Premium subscription is active."
      plan="premium"
      confirmed
      features={PLANS.premium.features.slice(1)}
      interval="year"
      returnHref={null}
    >
      <VerifyEmail email="sam@example.com" />
    </Bought>
  </Page>
);
export const SuccessLight: Story = { render: Success };
export const SuccessDark: Story = { render: Success, beforeEach: inDark };
const Start = () => (
  <Page>
    <Welcome />
  </Page>
);
export const WelcomeLight: Story = { render: Start };
export const WelcomeDark: Story = { render: Start, beforeEach: inDark };

/* Links in an email. */
const Leave = () => (
  <Page>
    <Unsubscribe token="made-up" />
  </Page>
);
export const UnsubscribeLight: Story = { render: Leave };
export const UnsubscribeDark: Story = { render: Leave, beforeEach: inDark };
