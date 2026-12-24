import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SessionProvider } from "next-auth/react";
import { expect, userEvent, within } from "storybook/test";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ButtonLink } from "~/@/components/uplift/primitives";
import { Ranking } from "~/@/components/uplift/top/ranking";
import { upliftHomeRows } from "~/@/mocks/fixtures/uplift-home";
import RedrawnLayout from "./(pages)/layout";
import UpliftLayout from "./layout";
import "~/styles/uplift/home.css";
import { figures, settled } from "./_story-frame";

/**
 * Redrawn pages, by the parts of them that need no server. The figures are the ASIC report of
 * 11 December 2026, from the home page's fixture.
 */
const stocks = upliftHomeRows.map(({ series, high, low, ...stock }) => ({
  ...stock,
  trend: series.values,
  range: Math.round((high - low) * 100) / 100,
}));

const meta: Meta = {
  title: "Uplift/Pages",
  parameters: {
    layout: "fullscreen",
    nextjs: { appDirectory: true, navigation: { pathname: "/top", segments: ["top"] } },
  },
  decorators: [
    (Story) => (
      <SessionProvider session={null} refetchOnWindowFocus={false}>
        <div className={figures.variable}>
          <UpliftLayout>
            <RedrawnLayout>
              <main id="content" className="sh-page sh-page--flat">
                <Story />
              </main>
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

const Top = () => (
  <>
    <PageHead
      kicker="Shorts"
      title="Most shorted ASX stocks"
      lead="The top 100 short positions on the ASX, ranked by the share of the company sold short."
      actions={
        <ButtonLink href="/screener" icon="filter">
          Screener
        </ButtonLink>
      }
    />
    <Ranking stocks={stocks} asOf="11 Dec 2026" />
  </>
);

export const TopLight: Story = { render: Top };
export const TopDark: Story = { render: Top, beforeEach: inDark };
export const TopFinds: Story = {
  render: Top,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const first = stocks[0]!;
    await userEvent.type(page.getByRole("searchbox", { name: "Find a stock in the list" }), first.code);
    await expect(page.getByRole("rowheader", { name: new RegExp(first.code) })).toBeVisible();
    await expect(page.getAllByRole("rowheader")).toHaveLength(1);
    await userEvent.click(page.getByRole("tab", { name: "Widest range" }));
    await expect(page.getByRole("columnheader", { name: "High less low" })).toBeVisible();
  },
};
