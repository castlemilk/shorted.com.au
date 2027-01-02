import localFont from "next/font/local";
import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import type { Session } from "next-auth";
import { SessionProvider } from "next-auth/react";
import { expect, mocked, userEvent, within } from "storybook/test";
import { AlertsPanels } from "~/@/components/uplift/alerts/alerts-panels";
import { fetchStockDataClient } from "~/@/lib/client-api";
import {
  upliftAlertEvents,
  upliftAlertHistory,
  upliftAlertMonitors,
} from "~/@/mocks/fixtures/uplift-alerts";
import { upliftHomeStocks } from "~/@/mocks/fixtures/uplift-home";
import { createAlertMonitor, listAlertEvents, listAlertMonitors } from "~/app/actions/alerts";
import { getSubscriptionStatus, type SubscriptionInfo } from "~/app/actions/subscription";
import type { TimeSeriesData } from "~/gen/stocks/v1alpha1/stocks_pb";
import RedrawnLayout from "./(pages)/layout";
import UpliftLayout from "./layout";
import "~/styles/uplift/alerts.css";
import { figures, holdThePicture, settled, takeThePicture } from "./_story-frame";

const wide = localFont({
  src: "../../fonts/archivo/Archivo-Latin-Wide-600.woff2",
  weight: "600",
  variable: "--font-uplift-wide",
});

/** The alerts page. The account is made up; the short positions are ASIC's of 11 December 2026. */
const member = {
  user: { id: "u1", name: "Sam", email: "sam@example.com", emailVerified: true },
  expires: "2099-01-01T00:00:00.000Z",
} as unknown as Session;
const stocks = upliftHomeStocks.map(({ code, name, industry, pct }) => ({
  productCode: code,
  name,
  industry,
  percentageShorted: pct,
}));
const most = upliftHomeStocks.slice(0, 5).map(({ code, name, pct }) => ({
  scope: "stock" as const,
  target: code,
  name,
  pct,
}));

const meta: Meta = {
  title: "Uplift/Alerts",
  parameters: {
    layout: "fullscreen",
    nextjs: { appDirectory: true, navigation: { pathname: "/alerts", segments: ["alerts"] } },
  },
  render: (_, { parameters }) => (
    <SessionProvider session={(parameters.session as Session | undefined) ?? null} refetchOnWindowFocus={false}>
      <div className={figures.variable}>
        <UpliftLayout>
          <RedrawnLayout>
            <main id="content" className={wide.variable}>
              <AlertsPanels industryNames={["Energy", "Materials"]} most={most} />
            </main>
          </RedrawnLayout>
        </UpliftLayout>
      </div>
    </SessionProvider>
  ),
  beforeEach: () => {
    mocked(getSubscriptionStatus).mockResolvedValue({ isPremium: true, tier: "premium" } as SubscriptionInfo);
    mocked(listAlertMonitors).mockResolvedValue({
      ok: true,
      monitors: upliftAlertMonitors,
      checkedThroughReportDate: "2026-12-11",
    });
    mocked(listAlertEvents).mockResolvedValue({ ok: true, events: upliftAlertEvents, totalCount: 2 });
    mocked(fetchStockDataClient).mockImplementation((code) =>
      Promise.resolve(upliftAlertHistory(code) as unknown as TimeSeriesData),
    );
    // The search is a plain request, so it is answered here.
    const ask = globalThis.fetch;
    globalThis.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.endsWith("/SearchStocks")) return ask(input, init);
      const { query } = JSON.parse(String(init?.body)) as { query: string };
      const words = query.toLowerCase();
      const found = stocks.filter(
        ({ productCode, name }) =>
          productCode.toLowerCase() === words || name.toLowerCase().includes(words),
      );
      return Promise.resolve(Response.json({ stocks: found.slice(0, 7) }));
    };
    return () => {
      globalThis.fetch = ask;
    };
  },
  play: ({ canvasElement }) => settled(canvasElement.ownerDocument),
};
export default meta;
type Story = StoryObj;

/** Set before the theme provider mounts, and put back after. */
const inDark = () => {
  localStorage.setItem("theme", "dark");
  return () => localStorage.removeItem("theme");
};
const lynas: Story["play"] = async ({ canvasElement }) => {
  const page = within(canvasElement);
  await userEvent.click(page.getByRole("button", { name: /Lynas Rare Earths/ }));
  await page.findByRole("slider");
  (canvasElement.ownerDocument.activeElement as HTMLElement | null)?.blur();
  await settled(canvasElement.ownerDocument);
  takeThePicture(canvasElement.ownerDocument);
};
const mine: Story["play"] = async ({ canvasElement }) => {
  const heading = await within(canvasElement).findByText("3 of 50");
  heading.closest("section")!.scrollIntoView({ block: "start" });
  await settled(canvasElement.ownerDocument);
  takeThePicture(canvasElement.ownerDocument);
};
const signedIn = { session: member };

export const VisitorLight: Story = {};
export const VisitorDark: Story = { beforeEach: inDark };
export const ChoosingLight: Story = { parameters: signedIn, play: lynas, beforeEach: holdThePicture };
export const ChoosingDark: Story = { parameters: signedIn, play: lynas, beforeEach: [holdThePicture, inDark] };
export const YoursLight: Story = { parameters: signedIn, play: mine, beforeEach: holdThePicture };
export const YoursDark: Story = { parameters: signedIn, play: mine, beforeEach: [holdThePicture, inDark] };
export const Work: Story = {
  parameters: signedIn,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    mocked(createAlertMonitor).mockImplementation((input) =>
      Promise.resolve({
        ok: true,
        emailDeliverable: true,
        monitor: { ...input, id: input.condition, threshold: null, createdAt: null },
      }),
    );
    await userEvent.type(page.getByRole("combobox"), "lynas");
    await userEvent.click(await page.findByRole("option", { name: /Lynas Rare Earths/ }));
    const slider = await page.findByRole("slider");
    await expect(slider).toHaveAttribute("aria-valuenow", "18");
    slider.focus();
    await userEvent.keyboard("{ArrowDown}{PageDown}");
    await expect(page.getByText(/^It’s already above 15.5%/)).toBeVisible();
    await userEvent.click(page.getByRole("switch", { name: "It raises money" }));
    await userEvent.click(page.getByRole("button", { name: "Turn on 3 alerts" }));
    await expect(await page.findByText("Three alerts are on for Lynas Rare Earths.")).toBeVisible();
  },
};
