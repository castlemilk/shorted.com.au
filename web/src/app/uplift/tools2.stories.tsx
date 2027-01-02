import type { Meta, StoryObj } from "@storybook/nextjs-vite";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SessionProvider } from "next-auth/react";
import { expect, userEvent, waitFor, within } from "storybook/test";
import shortPositions from "~/@/components/chat/__fixtures__/tool-results/query_short_positions-dro-6m.json";
import stockDetails from "~/@/components/chat/__fixtures__/tool-results/get_stock_details-bhp.json";
import topShorts from "~/@/components/chat/__fixtures__/tool-results/get_top_shorts-10.json";
import { ChatInput } from "~/@/components/chat/chat-input";
import { ChatThread } from "~/@/components/chat/chat-thread";
import { ChatFrame } from "~/@/components/uplift/chat/chat-frame";
import { CodeSample } from "~/@/components/uplift/docs/code-sample";
import { DocText } from "~/@/components/uplift/docs/doc-text";
import { DocsFrame } from "~/@/components/uplift/docs/docs-frame";
import { ThemeStocks } from "~/@/components/uplift/ideas/theme-stocks";
import { PageHead } from "~/@/components/uplift/page/page-head";
import { FigureStrip, Section } from "~/@/components/uplift/primitives";
import { Battlegrounds } from "~/@/components/uplift/stocks/battlegrounds";
import { DollarTable, MoverTable } from "~/@/components/uplift/stocks/dollar-tables";
import type { ChatMessage } from "~/@/hooks/use-chat";
import { upliftHomeRows } from "~/@/mocks/fixtures/uplift-home";
import { CLIENT_GUIDES } from "~/app/docs/api/clients/[language]/client-guides";
import RedrawnLayout from "./(pages)/layout";
import UpliftLayout from "./layout";
import "~/styles/uplift/ideas.css";
import "~/styles/uplift/kept-page.css";
import "~/styles/uplift/chat.css";
import "~/styles/uplift/tools2.css";
import { figures, settled } from "./_story-frame";

/**
 * The docs, the chat, the scans, battlegrounds and statistics, by the parts that need no server.
 * Short interest is ASIC's for 11 December 2026, from the home page's fixture. Scores, prices,
 * four week changes, days to cover and dollar values are made up. The chat's cards hold results
 * recorded from the API on 24 October 2026; its words are made up.
 */
const stocks = upliftHomeRows.slice(0, 10).map(({ code, name, industry, pct }, index) => ({
  code,
  name,
  industry: industry ?? "",
  shortPct: pct,
  shortPctChange4w: [0.4, 2.1, -0.7, 1.6, 0, 3.2, -1.4, 0.9, 2.2, -0.3][index]!,
  latestPrice: 1.24 + index * 3.1,
  priceChange1m: [-6.1, 12.4, 3.3, -14.2, 5.6, 8.8, -2.5, 0.7, -9.3, 4.1][index]!,
  daysToCover: [14.2, 9.6, 7.1, 5.4, 11.3, 8.8, 6.2, 12.7, 10.1, 4.9][index]!,
}));

const meta: Meta = {
  title: "Uplift/Docs, chat and scans",
  parameters: {
    layout: "fullscreen",
    nextjs: { appDirectory: true, navigation: { pathname: "/docs/api", segments: ["docs", "api"] } },
  },
  decorators: [
    (Story) => (
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <SessionProvider session={null} refetchOnWindowFocus={false}>
          <div className={figures.variable}>
            <UpliftLayout>
              <RedrawnLayout>
                <Story />
              </RedrawnLayout>
            </UpliftLayout>
          </div>
        </SessionProvider>
      </QueryClientProvider>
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

const endpoint = (name: string) => ({
  id: `post-${name.toLowerCase()}`,
  method: "POST" as const,
  path: `/shorts.v1alpha1.StockService/${name}`,
  summary: name,
  description: `${name}, from the reference.`,
});
const ENDPOINTS = ["GetStock", "GetStockData", "ListStocks"].map(endpoint);
const guide = CLIENT_GUIDES.python!;

const Docs = () => (
  <DocsFrame groups={[{ title: "StockService", endpoints: ENDPOINTS }]} endpoints={ENDPOINTS}>
    <PageHead
      kicker="Client guide"
      crumbs={[{ label: "API reference", href: "/docs/api" }, { label: guide.name }]}
      title={`${guide.name} client guide`}
      lead={guide.description}
    />
    <Section id="authentication" title="Authentication">
      <div className="sh-doctext">
        <p>
          <DocText text="Send an identifying `User-Agent`. See https://shorted.com.au/docs/data-licence." />
        </p>
      </div>
      <CodeSample title="Authenticated request" code={guide.authExample} />
    </Section>
    <Section id="top" title="Get the top shorted stocks">
      <CodeSample code={guide.getTopShortsExample} />
    </Section>
  </DocsFrame>
);
export const DocsLight: Story = { render: Docs };
export const DocsDark: Story = { render: Docs, beforeEach: inDark };
export const DocsMenuOpensAGroup: Story = {
  render: Docs,
  tags: ["no-visual"],
  play: async ({ canvasElement }) => {
    const page = within(canvasElement);
    const nav = page.getByRole("navigation", { name: "Docs" });
    await expect(within(nav).getByRole("link", { name: "API reference" })).toHaveAttribute(
      "aria-current",
      "page",
    );
    await userEvent.click(within(nav).getByText("Stock"));
    await waitFor(() => expect(within(nav).getByRole("link", { name: /GetStockData/ })).toBeVisible());
  },
};

const Scan = () => (
  <main id="content" className="sh-page sh-page--flat">
    <PageHead
      crumbs={[{ label: "Scans", href: "/scans" }, { label: "Heavily shorted ASX stocks" }]}
      kicker="Scan"
      title="Heavily shorted ASX stocks"
      lead="10% or more of issued shares sold short."
    />
    <FigureStrip
      label="The scan in figures"
      items={[
        { label: "Stocks in this scan", value: "10", sub: "ASIC report for 11 Dec 2026" },
        { label: "Shorts building", value: "6", sub: "Of 10, over 4 weeks" },
        { label: "Shorts leaving", value: "3", sub: "Of 10, over 4 weeks" },
        { label: "Price up in a month", value: "6", sub: "Of 10" },
      ]}
    />
    <ThemeStocks rows={stocks} caption="Heavily shorted ASX stocks" />
  </main>
);
export const ScanLight: Story = { render: Scan };
export const ScanDark: Story = { render: Scan, beforeEach: inDark };

const Statistics = () => (
  <main id="content" className="sh-page sh-page--flat">
    <PageHead kicker="Statistics" title="ASX short selling statistics" />
    <DollarTable
      caption="Largest short positions, in dollars"
      rows={stocks.slice(0, 5).map(({ code, name, industry, shortPct }, index) => ({
        code,
        name,
        industry,
        shortPct,
        dollarsShorted: 2.4e9 / (index + 1.3),
      }))}
    />
    <div className="sh-cols">
      <MoverTable
        title="Shorts building"
        rows={stocks.slice(0, 2).map((stock) => ({ ...stock, change4w: stock.shortPctChange4w }))}
      />
      <MoverTable
        title="Shorts covering"
        rows={[stocks[2]!, stocks[6]!].map((stock) => ({ ...stock, change4w: stock.shortPctChange4w }))}
      />
    </div>
  </main>
);
export const StatisticsLight: Story = { render: Statistics };
export const StatisticsDark: Story = { render: Statistics, beforeEach: inDark };

const battle = stocks.map(({ code, name, ...stock }, index) => ({
  ...stock,
  stockCode: code,
  companyName: name,
  logoUrl: "",
  squeezeScore: 82.4 - index * 6.3,
  divergenceScore: 61.2 - index * 4.1,
  marketCap: 1e9,
}));
const Battle = () => (
  <main id="content" className="sh-page sh-page--flat">
    <PageHead kicker="Battlegrounds" title="ASX short squeeze candidates" />
    <Battlegrounds initialRows={battle} initialTotal={140} />
  </main>
);
export const BattlegroundsLight: Story = { render: Battle };
export const BattlegroundsDark: Story = { render: Battle, beforeEach: inDark };

const said = (id: string, message: Partial<ChatMessage>): ChatMessage => ({
  id,
  role: "assistant",
  content: "",
  createdAt: new Date("2026-12-14T00:00:00Z"),
  ...message,
});
const MESSAGES = [
  said("1", { role: "user", content: "Which stocks are shorted most, and how has DroneShield moved?" }),
  said("2", {
    content: "These are the most shorted. DroneShield is on the list, and its line over six months is below.",
    toolCalls: [
      { toolName: "get_top_shorts", arguments: '{"limit":10}', result: JSON.stringify(topShorts) },
      {
        toolName: "query_short_positions",
        arguments: '{"stock_code":"DRO","period":"6m"}',
        result: JSON.stringify(shortPositions),
      },
      {
        toolName: "get_stock_details",
        arguments: '{"stock_code":"BHP"}',
        result: JSON.stringify(stockDetails),
      },
      { toolName: "get_peer_comparison", arguments: '{"stock_code":"BHP"}', result: "Error: timeout" },
    ],
  }),
];
const Chat = ({ messages = MESSAGES }: { messages?: ChatMessage[] }) => (
  <ChatFrame>
    <div className="flex max-w-7xl">
      <div className="flex min-w-0 flex-1 flex-col">
        <ChatThread
          messages={messages}
          status="ready"
          error={null}
          historyError={null}
          onRetry={() => undefined}
          onSuggest={() => undefined}
          variant="page"
        />
        <div className="border-t">
          <ChatInput onSend={() => undefined} status="ready" />
        </div>
      </div>
    </div>
  </ChatFrame>
);
const answered: Story["play"] = async ({ canvasElement }) => {
  await waitFor(
    () => expect(canvasElement.querySelector('[data-testid="chat-stock-card"]')).not.toBeNull(),
    // The card's code comes on its own, which a busy CI machine can be slow to send.
    { timeout: 40_000 },
  );
  await settled(canvasElement.ownerDocument);
};
export const ChatLight: Story = { render: () => <Chat />, play: answered };
export const ChatDark: Story = { render: () => <Chat />, play: answered, beforeEach: inDark };
export const ChatEmpty: Story = { render: () => <Chat messages={[]} /> };
