import type { ReactNode } from "react";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SessionProvider } from "next-auth/react";
import { expect, userEvent, within } from "storybook/test";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { BacktestTool } from "~/@/components/uplift/tools/backtest-tool";
import { CalculatorLinks } from "~/@/components/uplift/tools/calculator-page";
import { CalculatorTabs } from "~/@/components/uplift/tools/calculator-tabs";
import { DcfCalculator } from "~/@/components/uplift/tools/dcf-tool";
import { DislocationTool } from "~/@/components/uplift/tools/dislocation-tool";
import { SqueezeCalculator } from "~/@/components/uplift/tools/squeeze-tool";
import { StressCalculator } from "~/@/components/uplift/tools/stress-tool";
import { upliftHomeStocks } from "~/@/mocks/fixtures/uplift-home";
import RedrawnLayout from "./(pages)/layout";
import UpliftLayout from "./layout";
import "~/styles/uplift/tools.css";
import { figures, settled } from "./_story-frame";

/**
 * The calculators and the backtester. Codes, names and short interest are ASIC's report of
 * 11 December 2026, from the home page's fixture. The four-week change, the month's price, the
 * days to cover, the scores and the backtester's series are made up.
 */
const AS_OF = "2026-12-11";
const RATE = { rbaRatePct: 4.1, rbaAsOf: "2026-12-08" };
const STOCKS = upliftHomeStocks.slice(0, 48).map((stock, index) => ({
  stockCode: stock.code,
  companyName: stock.name,
  industry: stock.industry ?? "",
  shortPct: stock.pct,
  shortPctChange4w: Math.round((stock.change ?? 0) * 40) / 100,
  latestPrice: 5,
  priceChange1m: Math.round(Math.sin(index * 2.4) * 300) / 10,
  daysToCover: index % 9 === 8 ? 0 : 4 + ((index * 7) % 20),
  squeezeScore: 90 - index,
  divergenceScore: 50,
  marketCap: 2e9,
}));
const STRESS = {
  asOf: AS_OF,
  references: STOCKS.map((stock) => ({
    code: stock.stockCode,
    name: stock.companyName,
    shortPct: stock.shortPct,
    shortPctChange4w: stock.shortPctChange4w,
    daysToCover: stock.daysToCover || null,
  })),
};
const DISLOCATION = { stocks: STOCKS, asOf: AS_OF };

const meta: Meta = {
  title: "Uplift/Tools",
  parameters: {
    layout: "fullscreen",
    nextjs: {
      appDirectory: true,
      navigation: { pathname: "/calculators", segments: ["calculators"] },
    },
  },
  decorators: [
    (Story) => (
      <SessionProvider session={null} refetchOnWindowFocus={false}>
        <div className={figures.variable}>
          <UpliftLayout>
            <RedrawnLayout>
              <main id="content" className="sh-page sh-page--flat sh-tools">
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

const page = (title: string, lead: string, tool: ReactNode) =>
  function Page() {
    return (
      <>
        <PageHead
          crumbs={[{ label: "Calculators", href: "/calculators" }, { label: title }]}
          kicker="Calculator"
          title={title}
          lead={lead}
        />
        {tool}
      </>
    );
  };

const Squeeze = page(
  "ASX short squeeze calculator",
  "Set the shares short, the volume and how hard short sellers can buy, and see how long they need to get out.",
  <SqueezeCalculator />,
);
export const SqueezeLight: Story = { render: Squeeze };
export const SqueezeDark: Story = { render: Squeeze, beforeEach: inDark };
export const SqueezeAnswers: Story = {
  render: Squeeze,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    // 40 of 80 million shares, at a fifth of 8 million a day.
    await expect(view.getByText("25.0")).toBeVisible();
    const shares = view.getByLabelText("Shares short");
    await userEvent.clear(shares);
    await userEvent.type(shares, "40");
    await expect(view.getByText("12.5")).toBeVisible();
  },
};

const Dcf = page(
  "ASX reverse DCF calculator",
  "Start from the share price and work back to the ten years of cash flow growth it assumes.",
  <DcfCalculator {...RATE} />,
);
export const DcfLight: Story = { render: Dcf };
export const DcfDark: Story = { render: Dcf, beforeEach: inDark };
export const DcfNeedsCashFlow: Story = {
  render: Dcf,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const cash = view.getByLabelText("Free cash flow, last year");
    await userEvent.clear(cash);
    await userEvent.type(cash, "-5");
    await expect(view.getByText(/Enter a free cash flow above zero/)).toBeVisible();
  },
};

const Stress = page(
  "ASX portfolio stress test",
  "See how much of what you hold is a crowded short, and what a fast move in those stocks would do.",
  <StressCalculator {...STRESS} />,
);
export const StressLight: Story = { render: Stress };
export const StressDark: Story = { render: Stress, beforeEach: inDark };
export const StressTakesAList: Story = {
  render: Stress,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    await userEvent.click(view.getByRole("button", { name: /Your own list/ }));
    await userEvent.type(view.getByLabelText("One holding to a line"), "WTC 60\nQQQ 40");
    await userEvent.click(view.getByRole("button", { name: "Load holdings" }));
    await expect(view.getByRole("rowheader", { name: /WTC/ })).toBeVisible();
    await expect(view.getByLabelText("QQQ short interest")).toBeVisible();
    await userEvent.click(view.getByRole("button", { name: "Remove QQQ" }));
    await expect(view.queryByRole("rowheader", { name: /QQQ/ })).toBeNull();
  },
};

const Dislocation = page(
  "ASX dislocation matrix",
  "Four weeks of change in short interest against one month of share price.",
  <DislocationTool {...DISLOCATION} />,
);
export const DislocationLight: Story = { render: Dislocation };
export const DislocationDark: Story = { render: Dislocation, beforeEach: inDark };
export const DislocationReads: Story = {
  render: Dislocation,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    await userEvent.click(view.getByRole("button", { name: /Squeeze ignition, / }));
    await expect(view.getByRole("heading", { name: "Squeeze ignition" })).toBeVisible();
    const chart = view.getByRole("slider", { name: /change in short interest/ });
    chart.focus();
    await userEvent.keyboard("{Home}");
    const first = chart.getAttribute("aria-valuetext");
    await expect(chart).toHaveAttribute("aria-valuenow", "0");
    await userEvent.keyboard("{ArrowRight}");
    await expect(chart.getAttribute("aria-valuetext")).not.toBe(first);
    await userEvent.click(view.getByRole("button", { name: "Remove Group" }));
    await expect(view.getByRole("heading", { name: "Every stock on the chart" })).toBeVisible();
  },
};

/** The hub opens a tab once and keeps what was typed in it. */
export const Hub: Story = {
  tags: ["no-visual"],
  render: () => (
    <>
      <CalculatorTabs rate={RATE} stress={STRESS} dislocation={DISLOCATION} />
      <CalculatorLinks title="Each on its own page" />
    </>
  ),
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    const price = view.getByLabelText("Share price");
    await userEvent.clear(price);
    await userEvent.type(price, "9.5");
    await userEvent.click(view.getByRole("tab", { name: "Reverse DCF" }));
    await expect(await view.findByText("Growth in the price")).toBeVisible();
    await userEvent.click(view.getByRole("tab", { name: "Short squeeze" }));
    await expect(view.getByLabelText("Share price")).toHaveValue("9.5");
  },
};

/** Three years of weekdays, made up: short interest and a price that drift in waves. */
function madeUpSeries() {
  const days = Array.from({ length: 1095 }, (_, i) => new Date(Date.UTC(2023, 11, 12 + i))).filter(
    (day) => day.getUTCDay() % 6 !== 0,
  );
  return days.map((day, i) => ({
    date: day.toISOString().slice(0, 10),
    pct: Math.round((7.5 + 3 * Math.sin(i / 46)) * 100) / 100,
    close: Math.round((4 + 1.2 * Math.sin(i / 70) + i / 900) * 100) / 100,
  }));
}

/** Answers the backtester's two reads, and puts the real fetch back after. */
const withSeries = () => {
  const real = window.fetch;
  const rows = madeUpSeries();
  window.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : input.toString();
    if (url.includes("/api/stocks/short-series")) {
      return Promise.resolve(Response.json({ points: rows.map(({ date, pct }) => ({ date, pct })) }));
    }
    if (url.includes("/api/market-data/historical")) {
      return Promise.resolve(Response.json({ prices: rows.map(({ date, close }) => ({ date, close })) }));
    }
    return real(input, init);
  };
  return () => {
    window.fetch = real;
  };
};

const Backtest = page(
  "ASX short interest backtester",
  "Test a simple rule on one stock and see every trade it would have made.",
  <BacktestTool />,
);
const traded: Story["play"] = async ({ canvasElement }) => {
  await within(canvasElement).findByText("This rule returned");
  await settled(canvasElement.ownerDocument);
};
export const BacktestLight: Story = { render: Backtest, beforeEach: withSeries, play: traded };
export const BacktestDark: Story = {
  render: Backtest,
  beforeEach: () => {
    const undo = [inDark(), withSeries()];
    return () => undo.forEach((put) => put());
  },
  play: traded,
};
export const BacktestChangesRule: Story = {
  render: Backtest,
  tags: ["no-visual"],
  beforeEach: withSeries,
  play: async ({ canvasElement }) => {
    const view = within(canvasElement);
    await view.findByText("This rule returned");
    await userEvent.selectOptions(view.getByLabelText("Buy when"), "short_surge_20d");
    await expect(view.getByText(/is up 2.0 points or more in 20 trading days/)).toBeVisible();
    await userEvent.selectOptions(view.getByLabelText("Report lag"), "0");
    await expect(view.getByText(/Bought on the report date/)).toBeVisible();
  },
};
