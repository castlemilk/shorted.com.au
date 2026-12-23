import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SessionProvider } from "next-auth/react";
import { expect, fn, userEvent, within } from "storybook/test";
import type { StrategyCardProps } from "~/@/components/picks/strategy-card";
import {
  DashboardEmpty,
  DashboardHead,
  DashboardWait,
} from "~/@/components/uplift/ideas/dashboard-frame";
import {
  ExposureByStock,
  HoldingsTable,
  PortfolioFigures,
} from "~/@/components/uplift/ideas/portfolio-parts";
import { MarketRegime, OwnStrategy, StrategyTiles } from "~/@/components/uplift/ideas/strategies";
import { ThemeStocks } from "~/@/components/uplift/ideas/theme-stocks";
import { ThemeTiles } from "~/@/components/uplift/ideas/theme-tiles";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Button } from "~/@/components/uplift/primitives";
import { STRATEGIES } from "~/@/lib/strategies/registry";
import { THEMES } from "~/@/lib/themes/registry";
import { shortExposure } from "~/@/lib/uplift/portfolio";
import { strategyTiles } from "~/@/lib/uplift/strategies";
import RedrawnLayout from "./(pages)/layout";
import UpliftLayout from "./layout";
import "~/styles/uplift/ideas.css";
import { figures, settled } from "./_story-frame";

/**
 * Strategies, themes, the portfolio and the dashboards, by the parts of them that need no
 * server. Every figure here is made up, in the ranges the live pages show.
 */
const meta: Meta = {
  title: "Uplift/Ideas",
  parameters: {
    layout: "fullscreen",
    nextjs: {
      appDirectory: true,
      navigation: { pathname: "/strategies", segments: ["strategies"] },
    },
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

const exact = (count: number) => ({ count, atLeast: false });
const CARDS: StrategyCardProps[] = Object.values(STRATEGIES).map(({ slug, label, dek }, index) => ({
  slug,
  name: label,
  author: slug === "crowded-short-breakout" ? "Shorted" : "",
  tagline: dek,
  counts: {
    triggered: exact(index % 3),
    setup: exact(4 + index),
    unknown: exact(2),
    watch: exact(60),
  },
  ranked: 66 + index,
  leaders:
    index === 1
      ? []
      : [
          { code: "WTC", name: "WiseTech Global", logoUrl: "", status: "triggered" as const },
          { code: "LYC", name: "Lynas Rare Earths", logoUrl: "", status: "setup" as const },
        ],
}));
const { own, others } = strategyTiles(CARDS, []);
const named = <T extends object>(tile: T) => ({ ...tile, hold: "Days to weeks", rules: 6 });

const Strategies = () => (
  <>
    <PageHead
      kicker="Strategies"
      title="Strategies you can follow"
      lead="Each one is a set of rules run against every ASX stock after the close."
    />
    <MarketRegime
      regime={{
        indexCode: "XJO",
        asOf: "2026-12-11",
        regime: "uptrend",
        close: 8812.3,
        sma50: 8640,
        sma200: 8310,
        pctOff52wHigh: -1.4,
        verdict: "The index is above its rising averages. Breakouts have the market behind them.",
      }}
    />
    {own && <OwnStrategy tile={named(own)} />}
    <StrategyTiles tiles={others.map(named)} />
    <MarketRegime regime={null} />
  </>
);
export const StrategiesLight: Story = { render: Strategies };
export const StrategiesDark: Story = { render: Strategies, beforeEach: inDark };

const themes = Object.values(THEMES).slice(0, 6);
const Themes = () => (
  <>
    <PageHead kicker="Themes" title="ASX stock themes" lead="Hand-curated baskets of ASX codes." />
    <ThemeTiles
      themes={themes}
      stats={Object.fromEntries(
        themes.slice(0, 5).map(({ slug, tickers }, index) => [
          slug,
          { slug, medianShortPct: 1.42 + index * 1.13, constituents: tickers.length },
        ]),
      )}
    />
    <ThemeStocks
      caption={THEMES.uranium!.h1}
      rows={[
        ["LOT", "Lotus Resources", 16.95, 0.1, 0.19, -12.4, 14.2] as const,
        ["PDN", "Paladin Energy", 14.24, 3.1, 8.1, 27.2, 12.8] as const,
        ["DYL", "Deep Yellow", 10.63, 0, 1.92, 0, 0] as const,
      ].map(([code, name, shortPct, change, price, month, cover]) => ({
        code,
        name,
        industry: "Energy",
        shortPct,
        shortPctChange4w: change,
        latestPrice: price,
        priceChange1m: month,
        daysToCover: cover,
      }))}
    />
  </>
);
export const ThemesLight: Story = { render: Themes };
export const ThemesDark: Story = { render: Themes, beforeEach: inDark };

const HOLDINGS = [
  { symbol: "NXT", shares: 900, averagePrice: 9.8 },
  { symbol: "PLS", shares: 4000, averagePrice: 2.31 },
  { symbol: "FLT", shares: 500, averagePrice: 12.6 },
  { symbol: "NEW", shares: 100, averagePrice: 1.05 },
];
const PRICES: Record<string, number> = { NXT: 13.37, PLS: 2.75, FLT: 11.11 };
const SHORTS: Record<string, [number, number]> = { NXT: [14.75, 0.35], PLS: [12.27, -5.82], FLT: [9.94, 0] };
const quotes = new Map(
  Object.entries(PRICES).map(([symbol, price]) => [
    symbol,
    { symbol, price, change: 0, changePercent: 0, previousClose: price },
  ]),
);
const shorts = new Map(
  Object.entries(SHORTS).map(([symbol, [shortPct, change30dPp]]) => [
    symbol,
    { shortPct, change30dPp, asOfDate: "2026-12-11" },
  ]),
);
const exposure = shortExposure(
  HOLDINGS.map(({ symbol, shares }) => ({
    symbol,
    shares,
    marketValue: PRICES[symbol] === undefined ? null : PRICES[symbol] * shares,
    shortPct: SHORTS[symbol]?.[0] ?? null,
    change30dPp: SHORTS[symbol]?.[1] ?? null,
    asOfDate: "2026-12-11",
  })),
);
const remove = fn();

const PortfolioParts = () => (
  <>
    <PageHead
      kicker="Workspace"
      title="Portfolio"
      lead="What you hold, and how heavily each one is shorted."
      actions={
        <Button variant="primary" icon="plus">
          Add stock
        </Button>
      }
    />
    <PortfolioFigures
      holdings={HOLDINGS}
      priced={3}
      loading={false}
      data={{
        holdings: HOLDINGS,
        totalValue: 28588,
        totalCost: 24360,
        totalGainLoss: 4228,
        totalGainLossPercent: 17.36,
        topPerformer: { symbol: "NXT", gainLoss: 3213, percent: 36.43 },
        worstPerformer: { symbol: "FLT", gainLoss: -745, percent: -11.83 },
      }}
    />
    <HoldingsTable
      holdings={HOLDINGS}
      quotes={quotes}
      shorts={shorts}
      loading={false}
      loadingShorts={false}
      onRemove={remove}
    />
    <ExposureByStock
      parts={exposure.parts}
      weighted={exposure.parts.reduce((sum, { points }) => sum + points, 0)}
    />
    <PortfolioFigures holdings={HOLDINGS} priced={0} loading={false} data={null} />
  </>
);
export const PortfolioLight: Story = { render: PortfolioParts };
export const PortfolioDark: Story = { render: PortfolioParts, beforeEach: inDark };
export const PortfolioRemoves: Story = {
  render: PortfolioParts,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(page.getByRole("button", { name: "Remove PLS from the portfolio" }));
    await expect(remove).toHaveBeenCalledWith("PLS");
    await expect(
      page.getByRole("link", { name: "Set a short interest alert on PLS" }),
    ).toHaveAttribute("href", "/alerts?stock=PLS&condition=short-interest-rises&threshold=1.5");
  },
};

const head = {
  name: "My dashboard",
  canUndo: true,
  canRedo: false,
  onUndo: fn(),
  onRedo: fn(),
  onEdit: fn(),
  onCancel: fn(),
  onSave: fn(),
  onAdd: fn(),
};
const DashboardParts = () => (
  <>
    <DashboardHead {...head} editing={false} />
    <DashboardWait />
    <DashboardHead {...head} name="Second dashboard" editing />
    <DashboardEmpty onAdd={head.onAdd} />
  </>
);
export const DashboardsLight: Story = { render: DashboardParts };
export const DashboardsDark: Story = { render: DashboardParts, beforeEach: inDark };
