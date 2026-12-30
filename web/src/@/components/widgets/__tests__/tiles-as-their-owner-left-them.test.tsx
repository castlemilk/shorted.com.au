import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentType } from "react";
import { type WidgetConfig, type WidgetProps, WidgetType } from "~/@/types/dashboard";

const mockQuotes = jest.fn();
const mockScreen = jest.fn();
jest.mock("@/lib/stock-data-service", () => ({
  QUOTE_REFRESH_INTERVAL_MS: 300_000,
  getMultipleStockQuotes: (...args: unknown[]) => mockQuotes(...args) as unknown,
}));
jest.mock("~/app/actions/screenStocks", () => ({
  screenStocks: (...args: unknown[]) => mockScreen(...args) as unknown,
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush }) }));
const mockPush = jest.fn();

import { PortfolioSummaryWidget } from "../portfolio-summary-widget";
import { ScreenerWidget } from "../screener-widget";

const quote = (price: number, changePercent: number) => ({
  price, changePercent, change: 0, previousClose: price / (1 + changePercent / 100),
});

async function show(Tile: ComponentType<WidgetProps>, type: WidgetType, settings: object) {
  const onSettingsChange = jest.fn();
  const config = {
    id: "one", type, title: "One", settings,
    layout: { x: 0, y: 0, w: 6, h: 8 }, dataSource: { endpoint: "" },
  } as unknown as WidgetConfig;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Tile config={config} onSettingsChange={onSettingsChange} />
    </QueryClientProvider>,
  );
  await act(async () => void (await new Promise((done) => setTimeout(done, 20))));
  return onSettingsChange;
}

beforeEach(() => {
  mockQuotes.mockReset().mockResolvedValue(new Map([["CBA", quote(100, 2)], ["BHP", quote(40, 1)]]));
  mockScreen.mockReset().mockResolvedValue({ stocks: [{ stockCode: "PLS", shortPct: 19.4, shortPctChange4w: 1 }] });
  mockPush.mockReset();
});

const portfolio = (settings: object) => show(PortfolioSummaryWidget, WidgetType.PORTFOLIO_SUMMARY, settings);

it("an emptied portfolio stays empty, in place of made-up holdings", async () => {
  await portfolio({ portfolio: [] });
  expect(screen.getByText("No holdings in portfolio")).toBeInTheDocument();
  expect(mockQuotes).not.toHaveBeenCalled();
});

it("a new portfolio says that its holdings are examples, and one's own does not", async () => {
  await portfolio({});
  expect(screen.getByText(/^Example holdings/)).toBeInTheDocument();
});

it("a holding without a price is left out of the total and says so", async () => {
  await portfolio({ portfolio: [{ symbol: "CBA", shares: 2 }, { symbol: "XYZ", shares: 5 }] });
  expect(screen.queryByText(/^Example holdings/)).toBeNull();
  expect(screen.getByText("$200")).toBeInTheDocument();
  expect(screen.getByText("1 without a price")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: /Show Holdings/ }));
  expect(screen.getByText("No price")).toBeInTheDocument();
});

it("no prices at all is not a portfolio of $0", async () => {
  mockQuotes.mockResolvedValue(new Map());
  await portfolio({ portfolio: [{ symbol: "XYZ", shares: 5 }] });
  expect(screen.queryByText("$0")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
});

it("the smallest rise of a day on which all rise is not drawn as a fall", async () => {
  await portfolio({ portfolio: [{ symbol: "CBA", shares: 1 }, { symbol: "BHP", shares: 1 }] });
  expect(screen.getByText("+1.00%")).toHaveClass("text-green-600");
});

it("an emptied box for the shares keeps the holding as it was", async () => {
  const save = await portfolio({ portfolio: [{ symbol: "CBA", shares: 2 }] });
  fireEvent.click(screen.getByRole("button", { name: /Show Holdings/ }));
  fireEvent.click(screen.getByRole("button", { name: "Edit shares for CBA" }));
  fireEvent.change(screen.getByRole("spinbutton"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Save shares for CBA" }));
  expect(save).not.toHaveBeenCalled();
  expect(screen.getByText("2 shares")).toBeInTheDocument();
});

it("the screener tile asks for as many stocks as its settings say, and each is a link", async () => {
  await show(ScreenerWidget, WidgetType.SCREENER, { limit: 25 });
  expect(mockScreen.mock.calls[0]![3]).toBe(25);
  const link = await waitFor(() => screen.getByRole("link", { name: "PLS" }));
  expect(link).toHaveAttribute("href", "/shorts/PLS");
  fireEvent.click(link);
  expect(mockPush).not.toHaveBeenCalled();
});
