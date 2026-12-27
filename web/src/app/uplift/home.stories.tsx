import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import UpliftLayout from "./layout";
import { SessionProvider } from "next-auth/react";
import { expect, fn, userEvent, waitFor, within } from "storybook/test";
import { shortDate } from "~/@/components/uplift/format";
import { MoversCard } from "~/@/components/uplift/home/movers";
import { ShortList } from "~/@/components/uplift/home/short-list";
import { ShortsMap } from "~/@/components/uplift/home/shorts-map";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { Section } from "~/@/components/uplift/primitives";
import { SearchButton } from "~/@/components/uplift/search/search-button";
import {
  UPLIFT_HOME_AS_OF,
  upliftHomeRows,
  upliftHomeStocks,
} from "~/@/mocks/fixtures/uplift-home";
import "~/styles/uplift/lists.css";
import "~/styles/uplift/home.css";
import { figures, settled } from "./_story-frame";

/**
 * The uplift shell and the parts of its home page that need no server, on the real report of
 * 11 December 2026. The page itself (page.tsx) reads its data on the server.
 */
const reported = shortDate(UPLIFT_HOME_AS_OF, true);
const byChange = [...upliftHomeRows].sort((a, b) => (b.change ?? 0) - (a.change ?? 0));

function Hero() {
  const top = upliftHomeRows[0]!;
  return (
    <div className="sh-hero">
      <header className="sh-hero-words">
        <h1>
          <span className="sh-kicker">Shorting the ASX</span>
          Australia’s most shorted stocks, from official ASIC data
        </h1>
        <p className="sh-hero-lead">
          Everything you need to track shorting on the ASX: official ASIC short selling data,
          updated daily with a four trading day (T+4) delay.
        </p>
        <SearchButton large />
        <FigureStrip
          label="Key figures"
          items={[
            { label: "Most shorted", value: top.pct.toFixed(2), unit: "%", sub: top.name },
            {
              label: "10% short or more",
              value: String(upliftHomeStocks.filter(({ pct }) => pct >= 10).length),
              sub: "stocks",
            },
            { label: "Positions reported", value: "791", sub: "ETFs included" },
          ]}
        />
      </header>
      <ShortList initialRows={upliftHomeRows} />
    </div>
  );
}

const meta: Meta = {
  title: "Uplift/Home",
  parameters: { nextjs: { appDirectory: true, navigation: { pathname: "/", segments: [] } } },
  decorators: [
    (Story) => (
      <SessionProvider session={null} refetchOnWindowFocus={false}>
        <div className={figures.variable}>
          <UpliftLayout>
            <main id="content" className="sh-page">
              <Story />
            </main>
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

export const Light: Story = { render: () => <Hero /> };
export const Dark: Story = { render: () => <Hero />, beforeEach: inDark };

const Below = () => (
  <>
    <ShortsMap stocks={upliftHomeStocks} asOf={reported} />
    <Section id="moves" title="Biggest moves">
      <div className="sh-cols">
        <MoversCard title="Short interest rose" rows={byChange.slice(0, 5)} />
        <MoversCard title="Short interest fell" rows={byChange.slice(-5).reverse()} />
      </div>
    </Section>
  </>
);
export const MapLight: Story = { render: () => <Below /> };
export const MapDark: Story = { render: () => <Below />, beforeEach: inDark };

/** The stills alone: the clip and the glow wait for a visitor who allows motion. */
const still = () => {
  const real = window.matchMedia.bind(window);
  window.matchMedia = (query) =>
    query.includes("prefers-reduced-motion")
      ? ({ matches: true, addEventListener: fn(), removeEventListener: fn() } as unknown as MediaQueryList)
      : real(query);
  return () => {
    window.matchMedia = real;
  };
};
/** The end of the page: the links and the picture under them. */
const atTheEnd: Story["play"] = async ({ canvasElement }) => {
  const picture = canvasElement.querySelector(".sh-footer-pic");
  await expect(picture).not.toBeNull();
  picture?.scrollIntoView({ block: "end" });
  await settled(canvasElement.ownerDocument);
};
export const FooterLight: Story = { render: () => <></>, beforeEach: still, play: atTheEnd };
export const FooterDark: Story = {
  render: () => <></>,
  beforeEach: () => {
    const undo = [still(), inDark()];
    return () => undo.forEach((run) => run());
  },
  play: atTheEnd,
};
/** The links alone, which on a phone fill the screen. */
export const FooterLinks: Story = { render: () => <></>, beforeEach: still };

const openMenu =
  (name: "Products" | "Views"): NonNullable<Story["play"]> =>
  async ({ canvasElement }) => {
    const trigger = within(canvasElement).getByRole("button", { name });
    const panel = canvasElement.querySelector(`#${trigger.getAttribute("aria-controls")}`);
    await expect(panel).not.toBeVisible();
    await userEvent.click(trigger);
    await expect(trigger).toHaveAttribute("aria-expanded", "true");
    // It fades in from no opacity, which counts as not visible, and a busy machine can hold
    // back the frames that a fade needs for longer than the second that waitFor allows.
    await waitFor(() => expect(panel).toBeVisible(), { timeout: 8000 });
    await settled(canvasElement.ownerDocument);
  };
export const MenuViewsDark: Story = {
  render: () => <Hero />,
  beforeEach: inDark,
  play: openMenu("Views"),
};
export const MenuProductsLight: Story = { render: () => <Hero />, play: openMenu("Products") };
export const MenuCloses: Story = {
  render: () => <Hero />,
  tags: ["no-visual"],
  play: async (context) => {
    await openMenu("Views")(context);
    await userEvent.keyboard("{Escape}");
    const trigger = within(context.canvasElement).getByRole("button", { name: "Views" });
    await expect(trigger).toHaveAttribute("aria-expanded", "false");
    await expect(trigger).toHaveFocus();
  },
};
