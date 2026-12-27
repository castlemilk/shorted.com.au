import { create } from "@bufbuild/protobuf";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import UpliftLayout from "./layout";
import { SessionProvider } from "next-auth/react";
import { expect, fireEvent, mocked, userEvent, waitFor, within } from "storybook/test";
import { resetChartPrefsForTests } from "~/@/components/charts/chart-prefs";
import { StockChartHeading } from "~/@/components/charts/stock-chart-section";
import { UpliftStockChartPanel } from "~/@/components/uplift/chart/stock-chart-panel";
import { UpliftStockHeader } from "~/@/components/uplift/stock/stock-header";
import { UpliftStockTabs } from "~/@/components/uplift/stock/stock-tabs";
import { fetchStockDataClient } from "~/@/lib/client-api";
import { getHistoricalData } from "~/@/lib/stock-data-service";
import { historicalDataFixture, timeSeriesDataFixture } from "~/@/mocks/fixtures/short-data";
import { StockSchema } from "~/gen/stocks/v1alpha1/stocks_pb";
import "~/styles/uplift/chart.css";
import "~/styles/uplift/kept.css";
import "~/styles/uplift/stock.css";
import { figures, settled } from "./_story-frame";

/**
 * The uplift's stock page: header, tab bar and the stacked chart. The company is real; the
 * chart draws the shared fixture, which is made up, so its figures are not WiseTech's.
 */
const stock = create(StockSchema, {
  productCode: "WTC",
  name: "WISETECH GLOBAL LIMITED",
  industry: "Software & Services",
  percentageShorted: 14.9,
  finalClose: 54.5,
  daysToCover: 17.1,
  marketCap: 18.24e9,
});

function StockPage({ view }: { view?: "combined" | "short" | "price" }) {
  return (
    <main id="content" className="sh-page sh-page--stock">
      <UpliftStockHeader
        stockCode="WTC"
        stock={stock}
        change30d={4.33}
        asOf={new Date("2026-12-10T00:00:00Z")}
        observation={{
          date: "2026-12-10",
          pct: 14.9,
          reportedShortPositions: 50_099_171,
          totalProductInIssue: 336_345_245,
        }}
      />
      <UpliftStockTabs stockCode="WTC">
        <section aria-labelledby="stock-chart-heading">
          <StockChartHeading />
          <UpliftStockChartPanel stockCode="WTC" defaultView={view} />
        </section>
      </UpliftStockTabs>
    </main>
  );
}

const meta = {
  title: "Uplift/Stock",
  component: StockPage,
  parameters: {
    layout: "fullscreen",
    nextjs: {
      appDirectory: true,
      navigation: { pathname: "/shorts/WTC", segments: ["shorts", "WTC"] },
    },
  },
  decorators: [
    (Story) => (
      <SessionProvider session={null}>
        <div className={figures.variable}>
          <UpliftLayout>
            <Story />
          </UpliftLayout>
        </div>
      </SessionProvider>
    ),
  ],
  beforeEach: () => {
    resetChartPrefsForTests();
    mocked(fetchStockDataClient).mockResolvedValue(timeSeriesDataFixture("WTC", "1y"));
    mocked(getHistoricalData).mockResolvedValue(historicalDataFixture("WTC", "1y"));
  },
} satisfies Meta<typeof StockPage>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Set before the theme provider mounts, and put back after. */
const inDark = () => {
  localStorage.setItem("theme", "dark");
  return () => localStorage.removeItem("theme");
};

async function plot(canvasElement: HTMLElement): Promise<SVGSVGElement> {
  await settled(canvasElement.ownerDocument);
  return waitFor(() => {
    const svg = canvasElement.querySelector<SVGSVGElement>(".sh-sc-svg");
    if (!svg) throw new Error("The chart is not drawn yet");
    return svg;
  });
}

/** Presses, moves and lifts at shares of the plot's width, at the height of the price pane. */
async function sweep(svg: SVGSVGElement, from: number, to: number) {
  const box = svg.getBoundingClientRect();
  const at = (share: number) => ({
    clientX: box.left + box.width * share,
    clientY: box.top + 100,
    button: 0,
    pointerId: 1,
    pointerType: "mouse",
  });
  svg.setPointerCapture = () => undefined;
  await fireEvent.pointerDown(svg, at(from));
  await fireEvent.pointerMove(svg, at(to));
  await fireEvent.pointerUp(svg, at(to));
}

export const Light: Story = {
  play: async ({ canvasElement }) => {
    await plot(canvasElement);
  },
};

export const DarkWithIndicators: Story = {
  beforeEach: inDark,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await plot(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: /^Indicators/ }));
    await userEvent.click(canvas.getByRole("button", { name: /^SMA 50/ }));
    await userEvent.click(canvas.getByRole("button", { name: /^Short 30-day avg/ }));
    await userEvent.keyboard("{Escape}");
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "Remove SMA 50" })).toBeInTheDocument(),
    );
    // The clicks scroll the page by an amount that varies, and the picture needs one place.
    const heading = canvas.getByRole("heading", { name: "Price & short interest" });
    window.scrollBy(0, heading.getBoundingClientRect().top - 130);
  },
};

export const ShortView: Story = {
  args: { view: "short" },
  play: async ({ canvasElement }) => {
    await plot(canvasElement);
    await expect(within(canvasElement).queryByText("Volume")).toBeNull();
  },
};

export const Measured: Story = {
  beforeEach: inDark,
  play: async ({ canvasElement }) => {
    const svg = await plot(canvasElement);
    await userEvent.click(within(canvasElement).getByRole("button", { name: "Measure" }));
    await sweep(svg, 0.3, 0.6);
    await expect(within(canvasElement).getByText(/sessions,/)).toBeInTheDocument();
  },
};

/** The chart on its own, for a phone, where the header fills the first screen. */
export const ChartFirst: Story = {
  beforeEach: inDark,
  play: async ({ canvasElement }) => {
    const svg = await plot(canvasElement);
    svg.closest(".sh-scp")?.scrollIntoView({ block: "start" });
  },
};

/** A drag zooms, the keys pin a session, Escape gives the whole period back. */
export const ZoomAndKeys: Story = {
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const svg = await plot(canvasElement);
    await sweep(svg, 0.3, 0.6);
    await waitFor(() =>
      expect(canvas.getByRole("button", { name: "Reset zoom" })).toBeInTheDocument(),
    );
    svg.focus();
    await userEvent.keyboard("{ArrowLeft}");
    // The chart's own: the page's icon row has one too.
    const chart = within(svg.closest<HTMLElement>(".sh-scp")!);
    await expect(chart.getByRole("status")).toHaveTextContent(/^Pinned .*price .*short interest/);
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(canvas.queryByRole("button", { name: "Reset zoom" })).toBeNull());
  },
};

export const CandlesAndLines: Story = {
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const svg = await plot(canvasElement);
    await userEvent.click(canvas.getByRole("button", { name: "Candles" }));
    await waitFor(() => expect(svg.querySelector(".sh-sc-candle--up")).not.toBeNull());
    await userEvent.click(canvas.getByRole("button", { name: "Level line" }));
    await sweep(svg, 0.5, 0.5);
    await waitFor(() => expect(svg.querySelector(".sh-sc-draw")).not.toBeNull());
    await userEvent.click(canvas.getByRole("button", { name: "Clear the line" }));
    await waitFor(() => expect(svg.querySelector(".sh-sc-draw")).toBeNull());
  },
};
