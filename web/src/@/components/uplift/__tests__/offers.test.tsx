import { readFileSync } from "node:fs";
import { join } from "node:path";
import "@testing-library/jest-dom";
import { act, render as draw, screen } from "@testing-library/react";
import { ChartShareView } from "~/app/chart/[code]/chart-share-view";
import FeaturesPage from "~/app/features/page";
import type { LatestRow } from "~/@/lib/uplift/home-latest";
import { Welcome } from "../accounts/welcome";
import { LatestList } from "../home/latest-list";
import { UpliftLookProvider } from "../look";

let mockSession: { user: { id: string } } | null = null;
let mockPremium = false;
let mockFailed = false;
jest.mock("next-auth/react", () => ({
  useSession: () => ({ data: mockSession, status: mockSession ? "authenticated" : "unauthenticated" }),
}));
jest.mock("~/@/hooks/use-subscription", () => ({
  useSubscription: () => ({ isPremium: mockPremium, isLoading: false, failed: mockFailed }),
}));
jest.mock("next/dynamic", () => () => () => null);
jest.mock("~/app/features/features-showcase-client", () => ({ FeaturesShowcaseClient: () => null }));

const chart = <ChartShareView code="BHP" view="short" period="1y" company="BHP Group" />;
const uplift = (page: React.ReactNode) => <UpliftLookProvider>{page}</UpliftLookProvider>;
/** Drawn once a member's plan is known: that code comes in a file of its own. */
const render = (page: React.ReactElement) => act(async () => draw(page));
const link = (name: string | RegExp) => screen.queryByRole("link", { name });

function visit(as: "guest" | "free" | "premium") {
  mockSession = as === "guest" ? null : { user: { id: "u1" } };
  mockPremium = as === "premium";
}

test("a visitor is offered an account and Premium", async () => {
  visit("guest");
  const { unmount } = await render(uplift(<FeaturesPage />));
  expect(link("Start Free Account")).toBeInTheDocument();
  expect(link("Create Free Account")).toBeInTheDocument();
  expect(link("Upgrade to Premium")).toBeInTheDocument();
  unmount();
  (await render(uplift(<Welcome />))).unmount();
  await render(uplift(chart));
  expect(link("Sign up free")).toBeInTheDocument();
});

test("a free member is offered Premium and not the account they have", async () => {
  visit("free");
  const { unmount } = await render(uplift(<FeaturesPage />));
  expect(link(/Free Account/)).toBeNull();
  expect(link("Open your dashboards")).toHaveAttribute("href", "/dashboards");
  expect(link("Upgrade to Premium")).toBeInTheDocument();
  unmount();
  await render(uplift(<Welcome />));
  expect(link("View Premium")).toBeInTheDocument();
});

test("a Premium member is offered neither", async () => {
  visit("premium");
  const { unmount } = await render(uplift(<FeaturesPage />));
  expect(link(/Free Account|Upgrade to Premium|^Premium ·/)).toBeNull();
  unmount();
  const welcome = await render(uplift(<Welcome />));
  expect(screen.queryByText(/Upgrade to Premium/)).toBeNull();
  expect(link("View Premium")).toBeNull();
  expect(link("Set up an alert")).toHaveAttribute("href", "/alerts");
  welcome.unmount();
  await render(uplift(chart));
  expect(link("Sign up free")).toBeNull();
});

test("a member whose plan could not be read is neither offered Premium nor told that they have it", async () => {
  visit("free");
  mockFailed = true;
  await render(uplift(<Welcome />));
  mockFailed = false;
  expect(link("View Premium")).toBeNull();
  expect(screen.queryByText("Included in your plan")).toBeNull();
});

test("the home page makes its offer in one that a Premium member does not see", async () => {
  const rows: LatestRow[] = [
    { key: "a", kind: "Reports", day: "2027-01-01", title: "A week of shorts", href: "/reports/a", from: "Weekly report", mixed: true },
  ];
  visit("free");
  const { unmount } = await render(uplift(<LatestList rows={rows} />));
  // Beside the list on a computer and under it on a phone: CSS shows one.
  expect(screen.getAllByRole("link", { name: "See Premium" })[0]).toHaveAttribute("href", "/pricing");
  unmount();
  visit("premium");
  await render(uplift(<LatestList rows={rows} />));
  expect(link("A week of shorts")).toBeInTheDocument();
  expect(link("See Premium")).toBeNull();
  // And no other on the page, which needs the API to draw.
  const home = readFileSync(join(__dirname, "../../../../app/uplift/page.tsx"), "utf8");
  expect(home).not.toContain("/pricing");
});

test("today's look keeps its links", async () => {
  visit("premium");
  const { unmount } = await render(<FeaturesPage />);
  expect(link("Start Free Account")).toBeInTheDocument();
  expect(link("Upgrade to Premium")).toBeInTheDocument();
  unmount();
  await render(chart);
  expect(link("Sign up free")).toBeInTheDocument();
});
