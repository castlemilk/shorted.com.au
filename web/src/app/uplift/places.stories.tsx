import { create } from "@bufbuild/protobuf";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SessionProvider } from "next-auth/react";
import { expect, userEvent, within } from "storybook/test";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { Calculators } from "~/@/components/uplift/places/calculators";
import { GivenLines } from "~/@/components/uplift/places/given-lines";
import {
  Change,
  Facts,
  LinkGroups,
  LinkTiles,
  MarkedBars,
  Notice,
  PlaceList,
  SignedBars,
  Sources,
  StaleNotice,
} from "~/@/components/uplift/places/parts";
import {
  AgencyCuts,
  Capitulation,
  DiscountIndex,
  NationalFigures,
  StateCuts,
  SuburbCuts,
} from "~/@/components/uplift/places/price-drops";
import { FigureStrip } from "~/@/components/uplift/figure-strip";
import { ChartCard, Section } from "~/@/components/uplift/primitives";
import {
  AgencyPriceStatsSchema,
  StatePriceDropSummarySchema,
  SuburbPriceDropSchema,
} from "~/gen/shorts/v1alpha1/housing_pb";
import RedrawnLayout from "./(pages)/layout";
import UpliftLayout from "./layout";
import "~/styles/uplift/places.css";
import { figures, settled } from "./_story-frame";

/**
 * The housing, price-drops and economy pages, by the parts of them that need no server. Every
 * figure and every agency here is made up, to show the layout: none is a real price or reading.
 */
const meta: Meta = {
  title: "Uplift/Places",
  parameters: {
    layout: "fullscreen",
    nextjs: { appDirectory: true, navigation: { pathname: "/housing", segments: ["housing"] } },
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

/** A made-up series: one figure a quarter. */
const quarters = (from: number, count: number, start: number, step: number) =>
  Array.from({ length: count }, (_, index) => ({
    period: `${from + Math.floor(index / 4)}-${String((index % 4) * 3 + 1).padStart(2, "0")}-01`,
    value: Math.round(start * (1 + step * index + Math.sin(index / 5) * 0.06)),
  }));

const MadeUp = () => <Sources>Made-up figures, for the layout only.</Sources>;

const Housing = () => (
  <>
    <PageHead
      kicker="Housing"
      title="Australian house prices"
      art="housing"
      lead="National and capital-city dwelling prices, affordability, credit and household balance sheets."
    />
    <FigureStrip
      label="Housing at a glance"
      items={[
        {
          label: "National mean dwelling",
          value: "$1.00M",
          sub: (
            <>
              <Change value={3.2} /> yr
            </>
          ),
        },
        { label: "Strongest year", value: "+9.0%", sub: "Western Australia", href: "/housing/wa" },
        { label: "Household debt-to-income", value: "180%", sub: "RBA" },
        { label: "National dwelling price index", value: "210.0", sub: "First quarter = 100" },
      ]}
    />
    <div className="sh-cols sh-cols--wide-left">
      <ChartCard id="price" title="National mean dwelling price" sub="Quarterly">
        <GivenLines
          lines={[{ label: "Mean dwelling price", points: quarters(2011, 60, 480_000, 0.018) }]}
          label="National mean dwelling price"
          format={{ of: "housing", as: "aud" }}
          zero
        />
      </ChartCard>
      <ChartCard id="year" title="Change over a year" sub="By state">
        <SignedBars
          label="Change over a year, by state"
          items={[
            { key: "WA", name: "WA", value: 9 },
            { key: "QLD", name: "QLD", value: 6.5 },
            { key: "NSW", name: "NSW", value: -2.1 },
            { key: "VIC", name: "VIC", value: -3.4 },
          ]}
        />
      </ChartCard>
    </div>
    <div className="sh-pl-lists">
      <PlaceList
        title="Dearest"
        numbered
        rows={["First", "Second", "Third"].map((name, index) => ({
          key: name,
          name: `${name} suburb`,
          href: "/housing/vic",
          value: `$${3 - index}.00M`,
          note: <Change value={2 - index * 2} />,
        }))}
      />
      <PlaceList
        title="Cheapest"
        rows={["Fourth", "Fifth", "Sixth"].map((name, index) => ({
          key: name,
          name: `${name} suburb`,
          value: `$${300 + index * 20}K`,
        }))}
      />
    </div>
    <LinkTiles
      wide
      items={[
        {
          href: "/price-drops",
          title: "Price drops",
          body: "Where asking prices are falling.",
          icon: "trend-down",
        },
        {
          href: "/housing/calculators",
          title: "Calculators",
          body: "Repayments, deposits and stamp duty.",
          icon: "calculator",
        },
      ]}
    />
    <MadeUp />
  </>
);

const Capital = () => (
  <>
    <PageHead
      crumbs={[{ label: "Housing", href: "/housing" }, { label: "Capital cities" }]}
      kicker="Housing"
      title="Median house price by capital city"
    />
    <ChartCard
      id="medians"
      title="Median price, houses and attached dwellings"
      sub="The bar is established houses. The mark on it is attached dwellings."
    >
      <MarkedBars
        label="Capital city house prices"
        markLabel="attached dwellings"
        format={(value) => `$${value.toLocaleString("en-AU")}`}
        items={[
          { key: "a", name: "Sydney", value: 1_400_000, mark: 820_000 },
          { key: "b", name: "Brisbane", value: 1_000_000, mark: 700_000 },
          { key: "c", name: "Melbourne", value: 800_000, mark: 620_000 },
          { key: "d", name: "Darwin", value: 600_000 },
        ]}
      />
    </ChartCard>
    <Notice>
      The latest ABS observation is preliminary and may be revised in a later quarterly release.
    </Notice>
    <ChartCard id="both" title="House versus unit prices">
      <GivenLines
        lines={[
          { label: "Established houses", points: quarters(2002, 95, 380_000, 0.028) },
          { label: "Attached dwellings", points: quarters(2002, 95, 330_000, 0.017) },
        ]}
        label="House and unit price comparison"
        format={{ of: "housing", as: "aud" }}
      />
    </ChartCard>
    <LinkGroups
      groups={[
        {
          title: "Other capitals",
          links: [{ href: "/housing/capitals", label: "All capital city prices" }],
        },
        { title: "A group with none", links: [] },
      ]}
    />
    <MadeUp />
  </>
);

const NATIONAL = create(StatePriceDropSummarySchema, {
  stateCode: "AUS",
  droppedCount: 1200,
  totalActiveListings: 20_000,
  medianDropPct: 0.05,
  avgDropPct: 0.061,
  maxDropPct: 0.38,
  droppedValue: 70_000_000,
  droppedShare: 0.06,
  suburbsSwept14d: 400,
  catalogSuburbs: 500,
});
const STATES = ["VIC", "NSW", "WA"].map((stateCode, index) =>
  create(StatePriceDropSummarySchema, {
    stateCode,
    droppedCount: 400 - index * 100,
    totalActiveListings: 6000 - index * 1500,
    medianDropPct: 0.05,
    droppedValue: 20_000_000,
    droppedShare: 0.07 - index * 0.02,
    medianAsking: 850_000,
    medianSold: index ? 800_000 : 0,
    soldCount: index ? 12 : 0,
    // The last state was barely crawled, so it is listed and not ranked.
    suburbsSwept14d: index === 2 ? 3 : 90,
    catalogSuburbs: 100,
  }),
);
const SUBURBS = ["first", "second", "third"].map((salName, index) =>
  create(SuburbPriceDropSchema, {
    regionCode: salName,
    salName,
    stateCode: "VIC",
    droppedListingCount: 90 - index * 20,
    droppedShare: 0.2 - index * 0.04,
    medianDropPct: 0.055,
    maxDropPct: 0.2,
    medianAsking: 700_000,
  }),
);
const AGENCIES = [1, 2].map((number) =>
  create(AgencyPriceStatsSchema, {
    agencyId: String(number),
    agencyName: `Example agency ${number}`,
    source: "rea",
    stateCode: "VIC",
    droppedCount: 14 - number,
    avgDropPct: 0.05,
    totalDropValue: 900_000,
    activeListings: 80,
    medianAsking: 750_000,
    suburbsCovered: 6,
    agentNames: ["Example agent"],
  }),
);
/** The crawl stops being reliable after the 18th day. */
const INDEX = Array.from({ length: 24 }, (_, day) => ({
  snapshotDate: `2026-09-${String(day + 1).padStart(2, "0")}`,
  dropRate: 0.04 + day * 0.001,
  medianDropPct: 0.05,
  panelSuburbs: 300,
  coverageRatio: day < 18 ? 0.9 : 0.4,
  isGap: day >= 18,
  activeAddresses: 1000,
  droppedAddresses: 50,
  withdrawnThenRelisted: 40,
  delistedCount: 900,
}));

const PriceDrops = () => (
  <>
    <PageHead kicker="Housing" title="Historical asking-price cuts" />
    <StaleNotice
      freshness={{ stale: true, dataToLabel: "Data to 18 Sep 2026" }}
      scope="on this page"
    />
    <DiscountIndex points={INDEX} trackingSince="2026-09-01" />
    <NationalFigures national={NATIONAL} />
    <Section id="states" title="Drops by state">
      <StateCuts states={STATES} />
    </Section>
    <Section id="suburbs" title="Suburbs cutting hardest">
      <SuburbCuts suburbs={SUBURBS} />
    </Section>
    <Capitulation points={INDEX} />
    <Section id="agencies" title="Agencies cutting hardest">
      <AgencyCuts agencies={AGENCIES} />
    </Section>
    <MadeUp />
  </>
);

const Economy = () => (
  <>
    <PageHead
      kicker="Economy"
      title="Australian economy"
      art="economy"
      lead="Rates, prices, labour, trade and petroleum."
    />
    <div className="sh-pl-figs3">
      <FigureStrip
        label="The economy at a glance"
        items={[
          "Cash rate",
          "CPI",
          "Unemployment",
          "Trade balance",
          "AUD / USD",
          "Diesel",
          "Gold",
          "Brent",
          "US 10-year",
        ].map((label, index) => ({ label, value: `${(index + 1.5).toFixed(1)}%`, sub: "Made up" }))}
      />
    </div>
    <div className="sh-cols sh-cols--wide-left">
      <ChartCard
        id="series"
        title="Unemployment rate"
        sub={<code>labour.unemployment_rate.example</code>}
      >
        <GivenLines
          lines={[
            {
              label: "Unemployment rate",
              points: quarters(1990, 140, 600, 0).map(({ period, value }) => ({
                period,
                value: value / 100,
              })),
            },
          ]}
          label="Unemployment rate history"
          format={{ of: "economy", as: "percent" }}
        />
      </ChartCard>
      <Facts
        items={[
          { label: "Latest value", value: "6.1%", note: "Oct 2026" },
          { label: "Change from prior period", value: "+0.1%", note: "from Jul 2026" },
          { label: "Unit", value: "percent" },
          { label: "Source", value: "Example" },
        ]}
      />
    </div>
    <MadeUp />
  </>
);

const CalculatorPage = () => (
  <>
    <PageHead kicker="Housing" title="Home loan calculators" />
    <Calculators price={1_000_000} state="NSW" initialLoan={800_000} />
  </>
);

export const HousingLight: Story = { render: Housing };
export const HousingDark: Story = { render: Housing, beforeEach: inDark };
export const CapitalLight: Story = { render: Capital };
export const CapitalDark: Story = { render: Capital, beforeEach: inDark };
export const PriceDropsLight: Story = { render: PriceDrops };
export const PriceDropsDark: Story = { render: PriceDrops, beforeEach: inDark };
export const EconomyLight: Story = { render: Economy };
export const EconomyDark: Story = { render: Economy, beforeEach: inDark };
// A pay-off date is worked out from today's, so a picture of this page would change each month.
export const CalculatorsLight: Story = { render: CalculatorPage, tags: ["no-visual"] };
export const CalculatorsDark: Story = {
  render: CalculatorPage,
  tags: ["no-visual"],
  beforeEach: inDark,
};
export const CalculatorsWork: Story = {
  render: CalculatorPage,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const loan = page.getByRole("textbox", { name: "Loan amount, typed" });
    await userEvent.clear(loan);
    // Above the limit, so it is held at $3m.
    await userEvent.type(loan, "9000000");
    await userEvent.tab();
    await expect(loan).toHaveValue("3000000");
    const state = page.getByRole("combobox", { name: "State or territory" });
    await userEvent.selectOptions(state, "VIC");
    await expect(page.getByRole("region", { name: "VIC stamp duty" })).toBeVisible();
  },
};
