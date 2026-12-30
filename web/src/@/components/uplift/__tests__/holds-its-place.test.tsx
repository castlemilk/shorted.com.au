import "@testing-library/jest-dom";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { hydrateRoot } from "react-dom/client";
import type { ChartPoint } from "~/@/components/charts/types";
import { OpenAtTop } from "~/@/components/company/open-at-top";
import { StockLogo } from "../stock-logo";

// Faults that only the films of the real pages showed: something blinked, jumped or shut while the
// next thing loaded.

const at = (count: number): ChartPoint[] =>
  Array.from({ length: count }, (_, i) => ({ t: Date.UTC(2026, 0, i + 1), v: i + 1 }));
let mockData: Record<string, unknown>;
jest.mock("~/@/components/charts/use-stock-chart-data", () => ({
  useStockChartData: () => mockData,
}));
jest.mock("~/@/components/charts/use-indicator-history", () => ({
  useIndicatorHistory: () => ({ waiting: [], price: null, short: null }),
}));
jest.mock("~/@/components/ui/embed-dialog", () => ({ EmbedDialog: () => null }));
jest.mock("../chart/stacked-chart", () => ({
  StackedChart: ({ label, price }: { label: string; price: unknown[] }) => (
    <p role="application" aria-label={label}>
      {price.length} days
    </p>
  ),
}));
const mockChange = jest.fn();
jest.mock("~/@/components/charts/chart-prefs", () => {
  const { useState } = jest.requireActual<typeof import("react")>("react");
  return {
    useChartPrefs: ({ defaults }: { defaults: object }) => {
      const [prefs, set] = useState(defaults);
      return [
        prefs,
        (next: object) => {
          mockChange(next);
          set({ ...prefs, ...next });
        },
      ];
    },
  };
});
jest.mock("next/navigation", () => ({ usePathname: () => "/shorts/BHP" }));
jest.mock("next-auth/react", () => ({ useSession: () => ({ data: null, status: "unauthenticated" }) }));

import { UpliftStockChartPanel } from "../chart/stock-chart-panel";

const ready = (days: number) => ({
  short: at(days),
  price: at(days),
  volume: [],
  correlation: null,
  anyLoading: false,
  isError: false,
});

test("a chart stays until the next period is whole, and its name says which period it shows", () => {
  mockData = ready(5);
  const view = render(<UpliftStockChartPanel stockCode="BHP" />);
  const chart = () => screen.getByRole("application");
  expect(chart()).toHaveTextContent("5 days");
  const name = chart().getAttribute("aria-label");

  mockData = { ...ready(0), anyLoading: true };
  fireEvent.click(screen.getByRole("radio", { name: "3M" }));
  expect(chart()).toHaveTextContent("5 days");
  expect(chart()).toHaveAttribute("aria-label", name);
  // Half of it: the price has come and the short interest has not.
  mockData = { ...ready(0), price: at(2), anyLoading: true };
  view.rerender(<UpliftStockChartPanel stockCode="BHP" />);
  expect(chart()).toHaveTextContent("5 days");
  expect(chart().parentElement).toHaveAttribute("aria-busy", "true");

  mockData = ready(2);
  view.rerender(<UpliftStockChartPanel stockCode="BHP" />);
  expect(chart()).toHaveTextContent("2 days");
  expect(chart()).not.toHaveAttribute("aria-label", name);
  expect(chart().parentElement).not.toHaveAttribute("aria-busy");
});

test("a chart that did not load does not say that there is no data", () => {
  mockData = { ...ready(0), failed: { short: true, price: false } };
  const view = render(<UpliftStockChartPanel stockCode="BHP" defaultView="short" />);
  expect(screen.getByText("Short interest did not load. Try again in a minute.")).toBeInTheDocument();
  expect(screen.queryByText(/No chart data/)).toBeNull();
  view.unmount();
  // Half of it is drawn, and the other half is accounted for.
  mockData = { ...ready(5), short: [], failed: { short: true, price: false } };
  render(<UpliftStockChartPanel stockCode="BHP" />);
  expect(screen.getByRole("status")).toHaveTextContent("Short interest did not load, so only the price is drawn.");
});

test("the chart's tools do not come and go with its figures", () => {
  mockData = { ...ready(0), anyLoading: true };
  const view = render(<UpliftStockChartPanel stockCode="BHP" />);
  const again = (data: Record<string, unknown>) => {
    mockData = data;
    view.rerender(<UpliftStockChartPanel stockCode="BHP" />);
  };
  const style = () => screen.queryByRole("group", { name: "Price style" });
  expect(style()).toBeInTheDocument();
  again({ ...ready(5), correlation: 0.5 });
  expect(style()).toBeInTheDocument();
  mockData = { ...ready(0), anyLoading: true };
  fireEvent.click(screen.getByRole("radio", { name: "3M" }));
  expect(style()).toBeInTheDocument();
  expect(screen.getByText("Correlation")).toHaveTextContent("+0.50");
  // A stock with no prices has no price to style, once that is known.
  again({ ...ready(5), price: [] });
  expect(style()).not.toBeInTheDocument();
});

describe("a stock's page", () => {
  const scrollTo = jest.fn();
  beforeEach(() => {
    scrollTo.mockClear();
    window.scrollTo = scrollTo as never;
  });

  test("opens at its top from a link, and keeps the reader's place on the way back", () => {
    fireEvent.click(document.body);
    render(<OpenAtTop />);
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "instant" });
    scrollTo.mockClear();
    window.dispatchEvent(new PopStateEvent("popstate"));
    render(<OpenAtTop />);
    expect(scrollTo).not.toHaveBeenCalled();
    fireEvent.click(document.body);
  });

  test("that came with its HTML is left where the browser puts it", async () => {
    const page = document.createElement("div");
    page.innerHTML = renderToString(<OpenAtTop />);
    await act(async () => void hydrateRoot(page, <OpenAtTop />));
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

test("a company's tile drawn in the browser is no white square before its logo is there", async () => {
  const { container } = render(<StockLogo code="BHP" />);
  expect(container.firstChild).toHaveClass("is-waiting");
  fireEvent.load(container.querySelector("img")!);
  expect(container.firstChild).not.toHaveClass("is-waiting");
  // One that came with the page is as the server drew it.
  expect(renderToString(<StockLogo code="BHP" />)).not.toContain("is-waiting");
});
