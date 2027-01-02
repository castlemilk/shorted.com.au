import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SessionProvider } from "next-auth/react";
import { expect, userEvent, within } from "storybook/test";
import { DayMoves, DayTable } from "~/@/components/uplift/markets/day-table";
import { DivergenceBoard } from "~/@/components/uplift/markets/divergence-board";
import { GoDeeper } from "~/@/components/uplift/markets/go-deeper";
import { IndustryGlobe } from "~/@/components/uplift/markets/industry-globe";
import { IndustryMap } from "~/@/components/uplift/markets/industry-map";
import { IndustryRanking } from "~/@/components/uplift/markets/industry-ranking";
import {
  IndustryFigures,
  IndustryMix,
  IndustryTable,
} from "~/@/components/uplift/markets/industry-stocks";
import { PairCards } from "~/@/components/uplift/markets/pair-cards";
import { PairPanes } from "~/@/components/uplift/markets/pair-chart";
import { PairFigures } from "~/@/components/uplift/markets/pair-figures";
import { PairPicker } from "~/@/components/uplift/markets/pair-picker";
import { CrowdedTable, MoverTable, PulseIndustries } from "~/@/components/uplift/markets/pulse-tables";
import { ReportDays } from "~/@/components/uplift/markets/report-days";
import { ShortsPriceScatter } from "~/@/components/uplift/markets/shorts-price-scatter";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { ChartCard, Delta, Section } from "~/@/components/uplift/primitives";
import { StockLogo } from "~/@/components/uplift/stock-logo";
import { createSlug } from "~/@/lib/industry-slug";
import { buildDivergenceSignals } from "~/@/lib/signals/divergence";
import { seriesDates } from "~/@/lib/uplift/home-shorts";
import { dayRows } from "~/@/lib/uplift/markets";
import { byIndustry } from "~/@/lib/uplift/top-stocks";
import { upliftHomeRows } from "~/@/mocks/fixtures/uplift-home";
import { upliftIndustryGlobe } from "~/@/mocks/fixtures/uplift-industry-globe";
import RedrawnLayout from "./(pages)/layout";
import UpliftLayout from "./layout";
import "~/styles/uplift/markets.css";
import { figures, settled, still } from "./_story-frame";

/**
 * The market, industry, compare and pulse pages, by the parts that need no server. Short
 * interest and its three month change are ASIC's for 11 December 2026, from the home page's
 * fixture. The day before, prices, the four week changes and the filings are made up, and so
 * are the holders' names.
 */
const stocks = upliftHomeRows.map(({ series, high, low, ...stock }) => ({
  ...stock,
  trend: series.values,
  range: Math.round((high - low) * 100) / 100,
}));
const listed = stocks.slice(0, 20).map(({ code, name, pct, industry }) => ({
  productCode: code,
  name,
  percentageShorted: pct,
  industry,
  securityType: "ordinary",
}));
const rows = dayRows(
  { date: "2026-12-11", stocks: listed },
  {
    date: "2026-12-10",
    stocks: listed
      .slice(0, 19)
      .map((stock, i) => ({ ...stock, percentageShorted: stock.percentageShorted - ((i % 5) - 2) * 0.13 })),
  },
);
const industries = byIndustry(stocks).map((group) => ({
  name: group.name,
  slug: createSlug(group.name),
  stockCount: group.stocks.length,
  avgShortPercent: group.average,
  totalShortPercent: group.average * group.stocks.length,
  topStock: group.stocks[0]
    ? { code: group.stocks[0].code, name: group.stocks[0].code, shortPercent: group.stocks[0].pct }
    : null,
}));
const materials = industries[0]!;
const inMaterials = stocks
  .filter(({ industry }) => industry === materials.name)
  .map(({ code, pct }) => ({ code, name: code, shortPercent: pct, change: 0 }));

/** A stock's own reports, and a made-up price that drifts from `start`. */
const history = (code: string, start: number, drift: number) => {
  const { series } = upliftHomeRows.find((row) => row.code === code)!;
  const days = seriesDates(series).map((date) => Date.parse(date));
  return {
    code,
    short: days.map((t, i) => ({ t, v: series.values[i]! })),
    price: days.map((t, i) => ({ t, v: start + drift * i + Math.sin(i / 3) * start * 0.05 })),
  };
};

const signals = buildDivergenceSignals({
  shorts: stocks.slice(0, 12).map(({ code, name, pct }, i) => ({
    code,
    name,
    shortPct: pct,
    shortChangePp: i % 3 === 0 ? -1.2 : 0.8,
    daysToCover: 8 + i,
  })),
  notices: stocks.slice(0, 12).map(({ code, name }, i) => ({
    code,
    companyName: name,
    holder: `Example Holder ${i + 1}`,
    holderHref: null,
    holderKind: "institution",
    event: i % 4 === 3 ? "decreased" : "increased",
    votingPower: `${(5 + i / 2).toFixed(2)}%`,
    change: i % 4 === 3 ? "-1.10 pp" : "+1.10 pp",
    changePp: i % 4 === 3 ? -1.1 : 1.1,
    released: "2026-12-09",
    url: "",
  })),
  shortAsOf: "2026-12-11",
  noticesAsOf: "2026-12-09",
});

const meta: Meta = {
  title: "Uplift/Markets",
  parameters: {
    layout: "fullscreen",
    nextjs: { appDirectory: true, navigation: { pathname: "/market", segments: ["market"] } },
  },
  decorators: [
    (Story) => (
      <SessionProvider session={null} refetchOnWindowFocus={false}>
        <div className={figures.variable}>
          <UpliftLayout>
            <RedrawnLayout>
              <main id="content" className="sh-page sh-page--flat sh-markets">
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

const Market = () => (
  <>
    <PageHead
      kicker="Markets"
      title="The market, through the short book"
      lead="ASX short positions by industry and by trading day, from official ASIC data."
    />
    <IndustryMap stocks={stocks} asOf="11 Dec 2026" period="3 months" />
    <Section id="reports-by-day" title="Every report by day">
      <ReportDays
        dates={["2026-12-11", "2026-12-10", "2026-12-09", "2026-12-08", "2026-12-07", "2026-11-30", "2026-11-27"]}
      />
    </Section>
    <GoDeeper />
  </>
);
export const MarketLight: Story = { render: Market };
export const MarketDark: Story = { render: Market, beforeEach: inDark };

const Day = () => (
  <>
    <PageHead
      crumbs={[{ label: "Markets", href: "/market" }, { label: "11 Dec 2026" }]}
      title="ASX short positions on 11 December 2026"
    />
    <Section id="day-list" title={`The ${rows.length} most shorted securities`}>
      <DayTable rows={rows} date="2026-12-11" before="2026-12-10" />
    </Section>
    <DayMoves rows={rows} before="2026-12-10" />
  </>
);
export const DayLight: Story = { render: Day };
export const DayDark: Story = { render: Day, beforeEach: inDark };

const Industries = () => (
  <>
    <PageHead kicker="Industries" title="Short interest by industry" />
    <IndustryRanking industries={industries} />
  </>
);
export const IndustriesLight: Story = { render: Industries };
export const IndustriesDark: Story = { render: Industries, beforeEach: inDark };

const Globe = () => (
  <>
    <PageHead kicker="Industries" title="Short interest by industry" />
    <IndustryGlobe data={upliftIndustryGlobe} />
  </>
);
export const GlobeLight: Story = { render: Globe, beforeEach: still };
export const GlobeDark: Story = {
  render: Globe,
  beforeEach: () => {
    const [light, moving] = [inDark(), still()];
    return () => {
      light();
      moving();
    };
  },
};
export const GlobeOpens: Story = {
  render: Globe,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(page.getByRole("button", { name: /^Energy/ }));
    await userEvent.click(page.getByRole("button", { name: /^Paladin Energy/ }));
    await expect(page.getByRole("link", { name: "Open PDN" })).toBeVisible();
  },
};

const Industry = () => (
  <>
    <PageHead
      crumbs={[{ label: "Industries", href: "/industry" }, { label: materials.name }]}
      title={`${materials.name} short positions`}
    />
    <IndustryFigures industry={materials} stocks={inMaterials} />
    <IndustryTable stocks={inMaterials} />
    <IndustryMix name={materials.name} stocks={inMaterials} />
  </>
);
export const IndustryLight: Story = { render: Industry };
export const IndustryDark: Story = { render: Industry, beforeEach: inDark };

const Compare = () => (
  <>
    <PageHead kicker="Compare" title="Put two ASX stocks side by side" />
    <PairPicker />
    <Section id="featured-comparisons" title="Featured comparisons">
      <PairCards
        pairs={[
          { slug: "LOT-vs-LYC", a: "LOT", b: "LYC", industry: "Materials" },
          { slug: "NXT-vs-WTC", a: "NXT", b: "WTC", industry: "Software & Services" },
          { slug: "DRO-vs-PDN", a: "DRO", b: "PDN", industry: "" },
        ]}
        stocks={stocks}
      />
    </Section>
  </>
);
export const CompareLight: Story = { render: Compare };
export const CompareDark: Story = { render: Compare, beforeEach: inDark };
export const CompareRefuses: Story = {
  render: Compare,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.type(page.getByRole("textbox", { name: "First stock" }), "NXT");
    await userEvent.type(page.getByRole("textbox", { name: "Second stock" }), "nxt");
    await userEvent.click(page.getByRole("button", { name: "Compare" }));
    await expect(page.getByRole("alert")).toHaveTextContent("two different ASX codes");
  },
};

const Pair = () => (
  <>
    <PageHead
      crumbs={[{ label: "Compare", href: "/compare" }, { label: "NXT vs WTC" }]}
      title="NEXTDC and WiseTech Global"
      mark={
        <span className="sh-mk-marks">
          <StockLogo code="NXT" size={44} />
          <StockLogo code="WTC" size={44} />
        </span>
      }
    />
    <ChartCard id="pair-chart" title="Short interest and price" sub="NXT and WTC, past 3 months.">
      <PairPanes a={history("NXT", 13, 0.02)} b={history("WTC", 60, -0.1)} view="both" loading={false} />
    </ChartCard>
    <PairFigures
      asOf="11 Dec 2026"
      sides={[
        { code: "NXT", pct: 14.66, positions: 0, industry: "Software & Services" },
        { code: "WTC", pct: 15.2, positions: 0, industry: "Software & Services" },
      ]}
    />
  </>
);
export const PairLight: Story = { render: Pair };
export const PairDark: Story = { render: Pair, beforeEach: inDark };

const movers = stocks.slice(0, 5).map(({ code, name, pct, change }) => ({
  productCode: code,
  name,
  latestShortPosition: pct,
  change: change ?? 0,
}));
const Pulse = () => (
  <>
    <PageHead kicker="Market pulse" title="Who is adding, who is leaving" />
    <div className="sh-cols">
      <Section id="pulse-building" title="Shorts rose most">
        <MoverTable
          movers={movers}
          column="3 months"
          figure={({ change }) => <Delta value={change} />}
          alert="rises"
        />
      </Section>
      <Section id="pulse-industries" title="Most shorted industries">
        <PulseIndustries industries={industries.slice(0, 6)} />
      </Section>
    </div>
    <Section id="pulse-crowded" title="Crowded trades">
      <CrowdedTable
        rows={stocks.slice(0, 8).map(({ code, name, pct }, i) => ({
          code,
          name,
          shortPct: pct,
          shortPctChange4w: (i % 3) - 1,
          daysToCover: i === 2 ? 0 : 6 + i,
        }))}
      />
    </Section>
  </>
);
export const PulseLight: Story = { render: Pulse };
export const PulseDark: Story = { render: Pulse, beforeEach: inDark };

const Divergence = () => (
  <>
    <PageHead
      crumbs={[{ label: "Pulse", href: "/pulse" }, { label: "Divergence" }]}
      title="Short sellers against insiders and large holders"
    />
    <DivergenceBoard summary={signals} />
    <ShortsPriceScatter
      items={stocks.slice(0, 30).map(({ code, name, pct }, i) => ({
        code,
        name,
        x: ((i * 7) % 11) - 5,
        y: ((i * 13) % 60) - 22,
        size: pct,
      }))}
      foot="Changes in this story are made up."
    />
  </>
);
export const DivergenceLight: Story = { render: Divergence };
export const DivergenceDark: Story = { render: Divergence, beforeEach: inDark };
export const DivergenceFilters: Story = {
  render: Divergence,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(page.getByRole("tab", { name: /^Shorts covering \+ buying/ }));
    await expect(page.getAllByRole("rowheader")).toHaveLength(signals.counts.squeezeFuel);
    await userEvent.type(
      page.getByRole("searchbox", { name: "Filter by code, company or holder" }),
      "no such holder",
    );
    await expect(page.getByText(/No matching signals/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Export CSV" })).toBeDisabled();
  },
};
