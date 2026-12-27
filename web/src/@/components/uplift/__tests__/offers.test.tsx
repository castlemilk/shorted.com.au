import { readFileSync } from "node:fs";
import { join } from "node:path";
import "@testing-library/jest-dom";
import { render, screen } from "@testing-library/react";
import { ChartShareView } from "~/app/chart/[code]/chart-share-view";
import FeaturesPage from "~/app/features/page";
import { Welcome } from "../accounts/welcome";
import { UpliftLookProvider } from "../look";

let mockSession: { user: { id: string } } | null = null;
let mockPremium = false;
jest.mock("next-auth/react", () => ({
  useSession: () => ({ data: mockSession, status: mockSession ? "authenticated" : "unauthenticated" }),
}));
jest.mock("~/@/hooks/use-subscription", () => ({
  useSubscription: () => ({ isPremium: mockPremium, isLoading: false }),
}));
jest.mock("next/dynamic", () => () => () => null);
jest.mock("~/app/features/features-showcase-client", () => ({ FeaturesShowcaseClient: () => null }));

const chart = <ChartShareView code="BHP" view="short" period="1y" company="BHP Group" />;
const uplift = (page: React.ReactNode) => <UpliftLookProvider>{page}</UpliftLookProvider>;
const link = (name: string | RegExp) => screen.queryByRole("link", { name });

function visit(as: "guest" | "free" | "premium") {
  mockSession = as === "guest" ? null : { user: { id: "u1" } };
  mockPremium = as === "premium";
}

test("a visitor is offered an account and Premium", () => {
  visit("guest");
  const { unmount } = render(uplift(<FeaturesPage />));
  expect(link("Start Free Account")).toBeInTheDocument();
  expect(link("Create Free Account")).toBeInTheDocument();
  expect(link("Upgrade to Premium")).toBeInTheDocument();
  unmount();
  render(uplift(<Welcome />)).unmount();
  render(uplift(chart));
  expect(link("Sign up free")).toBeInTheDocument();
});

test("a free member is offered Premium and not the account they have", () => {
  visit("free");
  const { unmount } = render(uplift(<FeaturesPage />));
  expect(link(/Free Account/)).toBeNull();
  expect(link("Open your dashboards")).toHaveAttribute("href", "/dashboards");
  expect(link("Upgrade to Premium")).toBeInTheDocument();
  unmount();
  render(uplift(<Welcome />));
  expect(link("View Premium")).toBeInTheDocument();
});

test("a Premium member is offered neither", () => {
  visit("premium");
  const { unmount } = render(uplift(<FeaturesPage />));
  expect(link(/Free Account|Upgrade to Premium|^Premium ·/)).toBeNull();
  unmount();
  const welcome = render(uplift(<Welcome />));
  expect(screen.queryByText(/Upgrade to Premium/)).toBeNull();
  expect(link("View Premium")).toBeNull();
  expect(link("Set up an alert")).toHaveAttribute("href", "/alerts");
  welcome.unmount();
  render(uplift(chart));
  expect(link("Sign up free")).toBeNull();
});

// The home page needs the API to draw, so this reads its source.
test("the home page makes its offer in one that a Premium member does not see", () => {
  const home = readFileSync(join(__dirname, "../../../../app/uplift/page.tsx"), "utf8");
  const [, offer] = /<PremiumOffer>([^]*)<\/PremiumOffer>/.exec(home) ?? [];
  expect(offer).toContain("See Premium");
  expect(home.replace(offer!, "")).not.toContain('href="/pricing"');
});

test("today's look keeps its links", () => {
  visit("premium");
  const { unmount } = render(<FeaturesPage />);
  expect(link("Start Free Account")).toBeInTheDocument();
  expect(link("Upgrade to Premium")).toBeInTheDocument();
  unmount();
  render(chart);
  expect(link("Sign up free")).toBeInTheDocument();
});
