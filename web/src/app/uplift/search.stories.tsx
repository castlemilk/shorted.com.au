import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { SessionProvider } from "next-auth/react";
import { expect, mocked, userEvent, waitFor, within } from "storybook/test";
import { fetchStockDataClient } from "~/@/lib/client-api";
import { upliftAlertHistory } from "~/@/mocks/fixtures/uplift-alerts";
import { UPLIFT_HOME_AS_OF, upliftHomeStocks } from "~/@/mocks/fixtures/uplift-home";
import type { TimeSeriesData } from "~/gen/stocks/v1alpha1/stocks_pb";
import UpliftLayout from "./layout";
import { figures, holdThePicture, settled, takeThePicture } from "./_story-frame";

/** The search over a page. The short positions are ASIC's of 11 December 2026. */
const DAY = 86_400_000;
const daysBack = (days: number) => new Date(Date.parse(UPLIFT_HOME_AS_OF) - days * DAY).toISOString();
const ranking = {
  timeSeries: upliftHomeStocks.map(({ code, name, pct, change }) => ({
    productCode: code,
    name,
    latestShortPosition: pct,
    points: [
      { timestamp: daysBack(91), shortPosition: pct - (change ?? 0) },
      { timestamp: daysBack(0), shortPosition: pct },
    ],
  })),
};
const answers = (url: string, body: string): unknown => {
  if (url.endsWith("/GetTopShorts")) return ranking;
  if (!url.endsWith("/SearchStocks")) return null;
  const typed = (JSON.parse(body) as { query: string }).query.toLowerCase();
  return {
    stocks: upliftHomeStocks
      .filter(({ code, name }) => code.toLowerCase().startsWith(typed) || ` ${name.toLowerCase()}`.includes(` ${typed}`))
      .slice(0, 7)
      .map(({ code, name, industry, pct }) => ({ productCode: code, name, industry, percentageShorted: pct })),
  };
};

const meta: Meta = {
  title: "Uplift/Search",
  parameters: {
    layout: "fullscreen",
    nextjs: { appDirectory: true, navigation: { pathname: "/about", segments: ["about"] } },
  },
  render: () => (
    <SessionProvider session={null} refetchOnWindowFocus={false}>
      <div className={figures.variable}>
        <UpliftLayout>
          <main id="content" style={{ minHeight: 900 }} />
        </UpliftLayout>
      </div>
    </SessionProvider>
  ),
  beforeEach: () => {
    mocked(fetchStockDataClient).mockImplementation((code) =>
      Promise.resolve(upliftAlertHistory(code) as unknown as TimeSeriesData),
    );
    localStorage.setItem("shorted:recent-stocks", JSON.stringify([{ productCode: "WTC", name: "WiseTech Global" }]));
    const ask = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const answer = answers(input instanceof Request ? input.url : String(input), typeof init?.body === "string" ? init.body : "{}");
      return answer ? Promise.resolve(Response.json(answer)) : ask(input, init);
    };
    return () => {
      globalThis.fetch = ask;
      localStorage.removeItem("shorted:recent-stocks");
    };
  },
};
export default meta;
type Story = StoryObj;

const inDark = () => {
  localStorage.setItem("theme", "dark");
  return () => localStorage.removeItem("theme");
};
/** Opens the search, types, and waits for what it then says. */
const typed =
  (text: string, shows: RegExp): NonNullable<Story["play"]> =>
  async ({ canvasElement }) => {
    const page = within(canvasElement);
    await userEvent.click(page.getAllByRole("link", { name: "Search" })[0]!);
    await page.findByRole("option", { name: "Uranium" }, { timeout: 8000 });
    if (text) await userEvent.type(page.getByRole("combobox"), text);
    await waitFor(() => expect(page.getByRole("dialog")).toHaveTextContent(shows), { timeout: 8000 });
    await settled(canvasElement.ownerDocument);
    takeThePicture(canvasElement.ownerDocument);
  };

export const OpenLight: Story = { play: typed("", /Moved most/), beforeEach: holdThePicture };
export const OpenDark: Story = { play: typed("", /Moved most/), beforeEach: [holdThePicture, inDark] };
export const CompanyLight: Story = { play: typed("lyn", /Three months/), beforeEach: holdThePicture };
export const IndustryDark: Story = { play: typed("uranium", /This site follows/), beforeEach: [holdThePicture, inDark] };
export const NothingLight: Story = { play: typed("qantas frequent", /Nothing matches/), beforeEach: holdThePicture };
