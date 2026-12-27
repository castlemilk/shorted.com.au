import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentType } from "react";
import { WidgetType, type WidgetConfig, type WidgetProps } from "~/@/types/dashboard";

// A tile whose figures do not come says so and offers to try again. An empty one, or one of zeros,
// reads as the market's own answer.

const mockAnswers: Record<string, jest.Mock> = {
  getCorrelationMatrix: jest.fn(),
  getMultipleStockQuotes: jest.fn(),
  getHistoricalData: jest.fn(),
  getSectorPerformance: jest.fn(),
  fetchStockDataClient: jest.fn(),
  fetchStockClient: jest.fn(),
  fetchTopShortsClient: jest.fn(),
  fetchIndustryTreeMapClient: jest.fn(),
  screenStocks: jest.fn(),
};
const mockCall = (name: string) => (...args: unknown[]) => mockAnswers[name]!(...args) as unknown;
jest.mock("@/lib/stock-data-service", () => ({
  QUOTE_REFRESH_INTERVAL_MS: 30 * 60 * 1000,
  getCorrelationMatrix: mockCall("getCorrelationMatrix"),
  getMultipleStockQuotes: mockCall("getMultipleStockQuotes"),
  getHistoricalData: mockCall("getHistoricalData"),
  getSectorPerformance: mockCall("getSectorPerformance"),
}));
jest.mock("@/lib/client-api", () => ({
  fetchStockDataClient: mockCall("fetchStockDataClient"),
  fetchStockClient: mockCall("fetchStockClient"),
  fetchTopShortsClient: mockCall("fetchTopShortsClient"),
  fetchIndustryTreeMapClient: mockCall("fetchIndustryTreeMapClient"),
}));
jest.mock("~/app/actions/screenStocks", () => ({ screenStocks: mockCall("screenStocks") }));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: jest.fn() }), usePathname: () => "/dashboards" }));
jest.mock("~/@/hooks/use-widget-visibility", () => ({
  useWidgetVisibility: () => ({ ref: { current: null }, hasBeenVisible: true }),
}));
jest.mock("~/@/components/ui/tooltip", () => {
  const Plain = ({ children }: { children: React.ReactNode }) => <>{children}</>;
  return { Tooltip: Plain, TooltipProvider: Plain, TooltipTrigger: Plain, TooltipContent: () => null };
});
jest.mock("~/@/components/ui/select", () => {
  const Plain = ({ children }: { children?: React.ReactNode }) => <>{children}</>;
  return { Select: Plain, SelectContent: () => null, SelectItem: Plain, SelectTrigger: Plain, SelectValue: () => null };
});
jest.mock("~/@/components/ui/scroll-area", () => ({
  ScrollArea: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
jest.mock("~/@/components/ui/embed-dialog", () => ({ EmbedDialog: () => null }));
jest.mock("~/@/components/charts", () => ({ StockChart: () => <p>a chart</p> }));
jest.mock("@/components/charts/parent-size", () => ({
  ParentSize: ({ children }: { children: (size: object) => React.ReactNode }) => (
    <>{children({ width: 400, height: 400 })}</>
  ),
}));

import { CorrelationMatrixWidget } from "../correlation-matrix-widget";
import { IndustryTreemapWidget } from "../industry-treemap-widget";
import { MarketWatchlistWidget } from "../market-watchlist-widget";
import { ScreenerWidget } from "../screener-widget";
import { SectorPerformanceWidget } from "../sector-performance-widget";
import { StockChartWidget } from "../stock-chart-widget";
import { TimeSeriesWidget } from "../time-series-widget";
import { TopShortsWidget } from "../top-shorts-widget";
import { WatchlistWidget } from "../watchlist-widget";

const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 20))));

async function show(Tile: ComponentType<WidgetProps>, type: WidgetType, settings: object = {}) {
  const config = {
    id: "one", type, title: "One", settings,
    layout: { x: 0, y: 0, w: 4, h: 4 }, dataSource: { endpoint: "" },
  } as WidgetConfig;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <Tile config={config} />
    </QueryClientProvider>,
  );
  await settle();
  return view;
}

const points = { points: [{ timestamp: "2026-12-01", shortPosition: 4 }, { timestamp: "2026-12-02", shortPosition: 5 }] };
const prices = [{ date: "2026-12-01", close: 10 }, { date: "2026-12-02", close: 11 }];

let log: jest.SpyInstance;
beforeEach(() => {
  log = jest.spyOn(console, "error").mockImplementation(() => undefined);
  for (const answer of Object.values(mockAnswers)) answer.mockReset().mockRejectedValue(new Error("down"));
});
afterEach(() => log.mockRestore());

test.each([
  ["correlations", CorrelationMatrixWidget, WidgetType.CORRELATION_MATRIX, "getCorrelationMatrix"],
  ["industry map", IndustryTreemapWidget, WidgetType.INDUSTRY_TREEMAP, "fetchIndustryTreeMapClient"],
  ["screener", ScreenerWidget, WidgetType.SCREENER, "screenStocks"],
  ["short positions", TopShortsWidget, WidgetType.TOP_SHORTS, "fetchTopShortsClient"],
  ["Sector performance", SectorPerformanceWidget, WidgetType.SECTOR_PERFORMANCE, "getSectorPerformance"],
] as const)("the %s say that they did not load, and are asked for again", async (name, Tile, type, call) => {
  const { container } = await show(Tile, type);
  expect(screen.getByRole("alert")).toHaveTextContent(`${name} did not load.`);
  expect(container).not.toHaveTextContent("0.00");
  const before = mockAnswers[call]!.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await settle();
  expect(mockAnswers[call]!.mock.calls.length).toBeGreaterThan(before);
});

test("the top list is no empty list when its call answers with nothing, as it does when it fails", async () => {
  mockAnswers.fetchTopShortsClient!.mockResolvedValue(undefined);
  await show(TopShortsWidget, WidgetType.TOP_SHORTS);
  expect(screen.getByRole("alert")).toHaveTextContent("The short positions did not load.");
});

test("a pair of stocks without a correlation is no zero", async () => {
  mockAnswers.getCorrelationMatrix!.mockResolvedValue({ CBA: { CBA: 1, BHP: 0.42 }, BHP: { BHP: 1 } });
  const { container } = await show(CorrelationMatrixWidget, WidgetType.CORRELATION_MATRIX, { stocks: ["CBA", "BHP"] });
  const cells = [...container.querySelectorAll("rect + text")].map((cell) => cell.textContent);
  expect(cells).toEqual(["1.00", "0.42", "–", "1.00"]);
});

test("a chart draws the stocks it has, names the one that failed, and asks again", async () => {
  mockAnswers.fetchStockDataClient!.mockImplementation((code: string) =>
    code === "BHP" ? Promise.reject(new Error("down")) : Promise.resolve(points),
  );
  await show(TimeSeriesWidget, WidgetType.TIME_SERIES_ANALYSIS, { stocks: ["CBA", "BHP"] });
  expect(screen.getByText("a chart")).toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("BHP did not load.");
  mockAnswers.fetchStockDataClient!.mockResolvedValue(points);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await settle();
  expect(screen.queryByRole("status")).not.toBeInTheDocument();
});

test("a stock's chart says which half is missing, and keeps 'no data' for a stock that has none", async () => {
  mockAnswers.getHistoricalData!.mockResolvedValue(prices);
  const first = await show(StockChartWidget, WidgetType.STOCK_CHART, { stocks: ["CBA"], dataTypes: ["market", "shorts"] });
  expect(screen.getByText("a chart")).toBeInTheDocument();
  expect(screen.getByText("Short positions of CBA did not load.")).toBeInTheDocument();
  first.unmount();

  mockAnswers.getHistoricalData!.mockResolvedValue([]);
  const second = await show(StockChartWidget, WidgetType.STOCK_CHART, { stocks: ["CBA"], dataTypes: ["market"] });
  expect(screen.getByText("No Data Available")).toBeInTheDocument();
  second.unmount();

  mockAnswers.getHistoricalData!.mockRejectedValue(new Error("down"));
  await show(StockChartWidget, WidgetType.STOCK_CHART, { stocks: ["CBA"], dataTypes: ["market"] });
  expect(screen.getByRole("alert")).toHaveTextContent("Prices of CBA did not load.");
});

test.each([
  ["Watchlist", WatchlistWidget, WidgetType.WATCHLIST, { watchlist: ["CBA"] }],
  ["Market watchlist", MarketWatchlistWidget, WidgetType.MARKET_WATCHLIST, { stocks: ["CBA"] }],
] as const)("%s keeps its stocks and does not wait for prices that failed", async (_name, Tile, type, settings) => {
  await show(Tile, type, settings);
  expect(screen.getByText("CBA")).toBeInTheDocument();
  expect(screen.getAllByText("Some prices did not load.")).toHaveLength(1);
  expect(screen.queryByText("Loading...")).not.toBeInTheDocument();
  expect(screen.getAllByText("No price").length).toBeGreaterThan(0);
  const before = mockAnswers.getMultipleStockQuotes!.mock.calls.length;
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await settle();
  expect(mockAnswers.getMultipleStockQuotes!.mock.calls.length).toBeGreaterThan(before);
});
