import { useEffect, type ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import UpliftLayout from "./layout";
import { SessionProvider } from "next-auth/react";
import { Breadcrumbs } from "~/@/components/seo/breadcrumbs";
import { eyebrow, pageTitle } from "~/@/lib/typography";
import { type DislocationInputStock } from "~/@/lib/valuation/dislocation";
import { CalculatorsClient } from "~/app/calculators/calculators-client";
import SeasonalityPage from "~/app/seasonality/page";
import TemplatesPage from "~/app/templates/page";
import KeptLayout from "./(kept)/layout";
import { figures } from "./_story-frame";

/**
 * Current pages under the uplift's header and footer, which `kept-page.css` restyles: one of
 * reading, one of cards, and one of forms, tables and charts. The pages that read data on the
 * server cannot render here; they are made of the same parts.
 */
const meta: Meta = {
  title: "Uplift/Kept",
  parameters: {
    layout: "fullscreen",
    nextjs: { appDirectory: true, navigation: { pathname: "/seasonality", segments: ["seasonality"] } },
  },
};
export default meta;
type Story = StoryObj;

function Frame({ children }: { children: ReactNode }) {
  // The theme class is set by the provider in preview.tsx once it mounts.
  useEffect(() => window.scrollTo(0, 0), []);
  return (
    <SessionProvider session={null}>
      <div className={figures.variable}>
        <UpliftLayout>
          <KeptLayout>{children}</KeptLayout>
        </UpliftLayout>
      </div>
    </SessionProvider>
  );
}

/** Set before the theme provider mounts, and put back after. */
const inDark = () => {
  localStorage.setItem("theme", "dark");
  return () => localStorage.removeItem("theme");
};

// Made-up figures for real codes, in the ranges the live matrix shows.
const stock = (
  stockCode: string,
  companyName: string,
  industry: string,
  [shortPct, change, price, month, cover, squeeze, cap]: number[],
): DislocationInputStock => ({
  stockCode,
  companyName,
  industry,
  shortPct: shortPct ?? 0,
  shortPctChange4w: change ?? 0,
  latestPrice: price ?? 0,
  priceChange1m: month ?? 0,
  daysToCover: cover ?? 0,
  squeezeScore: squeeze ?? 0,
  divergenceScore: 50,
  marketCap: cap ?? 0,
});
const STOCKS = [
  stock("LYC", "Lynas Rare Earths", "Materials", [17.2, 2.2, 14.2, 23.6, 28.1, 96, 15.5e9]),
  stock("DRO", "DroneShield", "Capital Goods", [15.1, -0.9, 3.4, 48.6, 15.6, 85, 1.4e9]),
  stock("WTC", "WiseTech Global", "Software & Services", [15.0, 4.3, 54.5, -33.0, 16.8, 100, 20.1e9]),
  stock("PDN", "Paladin Energy", "Energy", [14.3, -0.5, 8.1, 27.2, 12.8, 84, 3.2e9]),
];

const heading = (kicker: string, title: string, lead: string) => (
  <section className="space-y-2 border-b border-border/40 pb-6">
    <p className={eyebrow}>{kicker}</p>
    <h1 className={pageTitle}>{title}</h1>
    <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">{lead}</p>
  </section>
);

const Calculator = ({ tab }: { tab: "dcf" | "dislocation" }) => (
  <div className="container space-y-8 py-6">
    <Breadcrumbs
      items={[
        { label: "Calculators", href: "/calculators" },
        { label: "Reverse-DCF Calculator", href: "/calculators/reverse-dcf" },
      ]}
    />
    {heading(
      "Valuation Modelling",
      "ASX Reverse-DCF Calculator",
      "Solve the 10-year cash-flow growth rate embedded in an ASX company's share price.",
    )}
    <CalculatorsClient
      rbaRatePct={4.1}
      rbaAsOf="2026-12-08"
      portfolioReferences={STOCKS.map((s) => ({
        code: s.stockCode,
        name: s.companyName,
        shortPct: s.shortPct,
        shortPctChange4w: s.shortPctChange4w,
        daysToCover: s.daysToCover,
      }))}
      portfolioAsOf="2026-12-16"
      dislocationStocks={STOCKS}
      defaultTab={tab}
    />
  </div>
);

export const Reading: Story = { render: () => <Frame><SeasonalityPage /></Frame> };
export const Cards: Story = { render: () => <Frame><TemplatesPage /></Frame> };
export const CardsDark: Story = { ...Cards, beforeEach: inDark };
export const Form: Story = { render: () => <Frame><Calculator tab="dcf" /></Frame> };
export const TableDark: Story = {
  render: () => <Frame><Calculator tab="dislocation" /></Frame>,
  beforeEach: inDark,
};
