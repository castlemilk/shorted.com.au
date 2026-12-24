import { useState, type ComponentProps } from "react";
import { create } from "@bufbuild/protobuf";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SessionProvider } from "next-auth/react";
import { expect, mocked, userEvent, within } from "storybook/test";
import { ScreenStocksResponseSchema } from "~/gen/shorts/v1alpha1/screener_pb";
import { AlertForm } from "~/@/components/uplift/alerts/alert-form";
import { EventRows } from "~/@/components/uplift/alerts/event-rows";
import { MonitorRows } from "~/@/components/uplift/alerts/monitor-rows";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { PositionList } from "~/@/components/uplift/positions/position-list";
import { Section } from "~/@/components/uplift/primitives";
import { Screener } from "~/@/components/uplift/screener/screener";
import { upliftHomeRows } from "~/@/mocks/fixtures/uplift-home";
import { screenStocks } from "~/app/actions/screenStocks";
import type { AlertEventView, AlertMonitorView } from "~/app/alerts/alert-model";
import RedrawnLayout from "./(pages)/layout";
import UpliftLayout from "./layout";
import "~/styles/uplift/list-pages.css";
import { figures, settled } from "./_story-frame";

/** The screener, the short positions list and alerts, by the parts that need no server. */
const meta: Meta = {
  title: "Uplift/Lists",
  parameters: {
    layout: "fullscreen",
    nextjs: { appDirectory: true, navigation: { pathname: "/shorts", segments: ["shorts"] } },
  },
  decorators: [
    (Story) => (
      <SessionProvider session={null} refetchOnWindowFocus={false}>
        <div className={figures.variable}>
          <UpliftLayout>
            <RedrawnLayout>
              <main id="content" className="sh-page sh-page--flat sh-lists">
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

/*
 * Short positions: the ASIC report of 11 December 2026, from the home page's fixture.
 */
const positions = {
  stocks: upliftHomeRows.map(({ series, high, low, ...stock }) => ({
    ...stock,
    trend: series.values,
    range: Math.round((high - low) * 100) / 100,
  })),
  next: 10,
  ended: false,
};
const Shorts = () => (
  <>
    <PageHead
      kicker="Shorts"
      title="ASX short positions, the full list"
      lead="Every short position reported to ASIC across the Australian Securities Exchange, most shorted first."
    />
    <PositionList initial={positions} />
  </>
);
export const ShortsLight: Story = { render: Shorts };
export const ShortsDark: Story = { render: Shorts, beforeEach: inDark };
export const ShortsMovers: Story = {
  render: Shorts,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(page.getByRole("tab", { name: "Biggest movers" }));
    await expect(page.getByRole("heading", { name: "Biggest increases" })).toBeVisible();
    await userEvent.click(page.getByRole("tab", { name: "Most volatile" }));
    await expect(page.getByRole("columnheader", { name: "High less low" })).toBeVisible();
  },
};

/*
 * Screener: short interest, change, days to cover, price and market value are of the ASIC report of
 * 16 December 2026. The volume, P/E, yield, director and news figures are made up.
 */
type Row = [
  code: string,
  name: string,
  industry: string,
  short: number,
  change: number,
  cover: number,
  price: number,
  cap: number,
  pe: number,
  dividend: number,
  directors: number,
  tone: number,
];
const ROWS: Row[] = [
  ["LYC", "Lynas Rare Earths", "Materials", 17.17, 2.2, 28.1, 23.6, 15.5e9, 0, 0, 0, 0.31],
  ["LOT", "Lotus Resources", "Materials", 17.15, 0.6, 29.2, 12.9, 100e6, 0, 0, 84_000, -0.35],
  ["DRO", "DroneShield", "Capital Goods", 15.05, -0.9, 15.6, 48.6, 1.4e9, 61.2, 0, -410_000, 0.12],
  ["WTC", "WiseTech Global", "Software & Services", 14.97, 4.3, 16.8, 33, 20.1e9, 72.4, 0.31, 0, 0],
  ["PLS", "PLS Group", "Materials", 12.27, -5.8, 8.1, 5, 11.2e9, 0, 0, 0, 0.24],
  ["FLT", "Flight Centre Travel Group", "Consumer Services", 10.94, 0, 26.8, 0.1, 2.2e9, 15.7, 3.4, 52_000, -0.05],
  ["CUV", "Clinuvel Pharmaceuticals", "Not Applic", 9.28, -0.2, 17.6, -22.8, 280e6, 9.8, 0.9, 0, 0],
  ["EDV", "Endeavour Group", "Consumer Staples Distribution & Retail", 9, 0.3, 36.2, -9.6, 5.6e9, 13.1, 5.9, 120_000, 0],
];
const answer = create(ScreenStocksResponseSchema, {
  totalCount: 112,
  stocks: ROWS.map(
    ([stockCode, companyName, industry, shortPct, shortPctChange4w, daysToCover, priceChange1m, marketCap, peRatio, dividendYield, netDirectorBuyValue, avgSentiment]) => ({
      stockCode,
      companyName,
      industry,
      shortPct,
      shortPctChange4w,
      daysToCover,
      priceChange1m,
      marketCap,
      peRatio,
      dividendYield,
      netDirectorBuyValue,
      avgSentiment,
      newsCount30d: avgSentiment === 0 ? 0 : 4,
      avgVolume20d: BigInt(1_250_000),
    }),
  ),
});
const withPreset = {
  nextjs: {
    appDirectory: true,
    navigation: { pathname: "/screener", segments: ["screener"], query: { preset: "hard-to-cover" } },
  },
};
const Screen = () => (
  <>
    <PageHead
      kicker="Screener"
      title="ASX short interest screener"
      lead="Start from a preset to find short squeeze candidates, dividend stocks under pressure or hard to cover positions."
    />
    <Screener>{null}</Screener>
  </>
);
const found = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  await within(canvasElement).findByRole("rowheader", { name: /LYC/ });
  await settled(canvasElement.ownerDocument);
};
const answered = () => {
  mocked(screenStocks).mockResolvedValue(answer);
};
export const ScreenerLight: Story = {
  render: Screen,
  parameters: withPreset,
  beforeEach: answered,
  play: found,
};
export const ScreenerDark: Story = {
  render: Screen,
  parameters: withPreset,
  beforeEach: () => {
    answered();
    return inDark();
  },
  play: found,
};
export const ScreenerFilters: Story = {
  render: Screen,
  parameters: withPreset,
  tags: ["no-visual"],
  beforeEach: answered,
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await found({ canvasElement });
    await expect(page.getByRole("textbox", { name: "Days to cover, at least" })).toHaveValue("5");
    await userEvent.click(page.getByRole("button", { name: "Remove Days to cover" }));
    await expect(page.getByRole("textbox", { name: "Days to cover, at least" })).toHaveValue("");
    await expect(page.getByRole("button", { name: "Remove Short interest" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Update the list" })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: /^Market cap/ }));
    await expect(await page.findByRole("columnheader", { name: /Market cap/ })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
  },
};

/* Alerts: a made-up account. */
const monitor = (over: Partial<AlertMonitorView> & Pick<AlertMonitorView, "id" | "target">): AlertMonitorView => ({
  scope: "stock",
  condition: "short-interest-above",
  threshold: 15,
  cadence: "Daily",
  status: "active",
  createdAt: "2026-11-02T00:00:00.000Z",
  lastEventReportDate: null,
  lastDeliveryState: null,
  lastEventAt: null,
  ...over,
});
const monitors = [
  monitor({ id: "m1", target: "WTC", lastEventReportDate: "2026-12-07", lastDeliveryState: "sent" }),
  monitor({
    id: "m2",
    target: "NXT",
    condition: "short-interest-rises",
    threshold: 1.5,
    cadence: "Weekly",
    lastEventReportDate: "2026-11-06",
    lastDeliveryState: "skipped-no-email",
  }),
  monitor({ id: "m3", target: "Materials", scope: "industry", condition: "new-top-ten-entry", threshold: null, status: "paused" }),
];
const events: AlertEventView[] = [
  {
    id: "e1",
    monitorId: "m1",
    scope: "stock",
    target: "WTC",
    condition: "short-interest-above",
    threshold: 15,
    cadence: "Daily",
    reportDate: "2026-12-07",
    comparedToDate: "2026-12-04",
    companies: [
      {
        productCode: "WTC",
        companyName: "WiseTech Global",
        latestPercent: 16.38,
        previousPercent: 10.93,
        changePoints: 5.45,
        rank: 0,
        previousRank: 0,
      },
    ],
    companiesTotal: 1,
    deliveryState: "sent",
    sentAt: null,
    createdAt: null,
  },
  {
    id: "e2",
    monitorId: "m3",
    scope: "industry",
    target: "Materials",
    condition: "new-top-ten-entry",
    threshold: null,
    cadence: "Daily",
    reportDate: "2026-11-20",
    comparedToDate: "2026-11-19",
    companies: [
      {
        productCode: "ELV",
        companyName: "Elevra Lithium",
        latestPercent: 9.1,
        previousPercent: 8.72,
        changePoints: 0.38,
        rank: 10,
        previousRank: 0,
      },
    ],
    companiesTotal: 3,
    deliveryState: "skipped-paused",
    sentAt: null,
    createdAt: null,
  },
];

function Alerts() {
  const [scope, setScope] = useState<Builder["scope"]>("stock");
  const [condition, setCondition] = useState<Builder["condition"]>("short-interest-above");
  const [cadence, setCadence] = useState<Builder["cadence"]>("Daily");
  const [threshold, setThreshold] = useState("15");
  const [stockCode, setStockCode] = useState("WTC");
  const [industry, setIndustry] = useState("Materials");
  const [saves, setSaves] = useState(0);
  const target = scope === "industry" ? industry.trim() : stockCode.trim().toUpperCase();
  const builder: Builder = {
    scope,
    setScope,
    condition,
    setCondition,
    cadence,
    setCadence,
    threshold,
    setThreshold,
    stockCode,
    setStockCode,
    industry,
    setIndustry,
    target,
    canCreate: target.length > 0,
    summary: "",
    draft: null,
    saving: false,
    savedWithoutEmail: false,
    unverifiedEmail: null,
    saveError:
      saves > 0
        ? "You already have the most active alerts allowed. Pause or delete one to add another."
        : null,
    handleSave: () => {
      setSaves(saves + 1);
      return Promise.resolve();
    },
  };
  const [kept, setKept] = useState(monitors);
  return (
    <>
      <PageHead
        kicker="Workspace"
        title="Short interest alerts"
        lead="Know when a short position crosses a level, moves sharply between reports or enters its industry’s top ten."
      />
      <AlertForm builder={builder} industryNames={["Energy", "Materials"]} />
      <Section id="your-alerts" title="Your alerts">
        <MonitorRows
          monitors={kept}
          verified={false}
          onToggle={({ id }) =>
            setKept(
              kept.map((item) =>
                item.id === id ? { ...item, status: item.status === "active" ? "paused" : "active" } : item,
              ),
            )
          }
          onDelete={({ id }) => setKept(kept.filter((item) => item.id !== id))}
        />
      </Section>
      <Section id="fired" title="Fired" sub="What has set off an alert, newest report first.">
        <EventRows events={events} />
      </Section>
    </>
  );
}
type Builder = ComponentProps<typeof AlertForm>["builder"];

export const AlertsLight: Story = { render: () => <Alerts /> };
export const AlertsDark: Story = { render: () => <Alerts />, beforeEach: inDark };
export const AlertsWork: Story = {
  render: () => <Alerts />,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(page.getByRole("button", { name: /^Squeeze surge/ }));
    await expect(page.getByLabelText("Tell me when")).toHaveValue("short-interest-rises");
    await expect(page.getByText(/WTC rises by 1.5 points or more/)).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Save alert" }));
    await expect(page.getByRole("alert")).toHaveTextContent("most active alerts allowed");

    await userEvent.click(page.getByRole("button", { name: "Delete Short interest above 15%, WTC" }));
    await expect(page.getByRole("button", { name: "Keep alert" })).toHaveFocus();
    await userEvent.click(page.getByRole("button", { name: "Delete alert" }));
    await expect(page.queryByRole("button", { name: "Delete Short interest above 15%, WTC" })).toBeNull();
  },
};
