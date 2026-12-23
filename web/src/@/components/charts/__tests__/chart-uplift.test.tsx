/**
 * The charts in the UI uplift (`<html data-ui="uplift">`). Every other test in
 * this folder runs without the attribute and holds the classic site to what it
 * always drew; these hold the uplift's side: chart tokens, never gain or loss as
 * a series, and the direction rule on a change (short interest rising is loss).
 */
import { render, within } from "@testing-library/react";
import { ChartReadoutStrip } from "../chart-readout-strip";
import { readoutSentiment, type ReadoutDelta, type ReadoutModel } from "../chart-readout";
import { regionPaint } from "../chart-regions";
import { chartTheme, INDICATOR_COLORS, seriesColor } from "../chart-theme";
import { StockChartInner } from "../StockChart";
import type { ChartSeriesSpec } from "../types";

const MINUS = "\u2212";
const DAY = 86_400_000;
const T0 = Date.UTC(2026, 0, 1);
const TOKEN = /^hsl\(var\(--[\w-]+\)( \/ 0?\.\d+)?\)$/;

function setLook(look: "uplift" | null) {
  if (look) document.documentElement.setAttribute("data-ui", look);
  else document.documentElement.removeAttribute("data-ui");
}

afterEach(() => setLook(null));

describe("chart-theme in the uplift", () => {
  it("draws every colour from a chart token, never gain or loss, and the classic site keeps its own", () => {
    setLook("uplift");
    for (const value of [chartTheme.axis, chartTheme.grid, chartTheme.crosshair, chartTheme.volume]) {
      expect(value).toMatch(TOKEN);
    }
    for (const value of Object.values(INDICATOR_COLORS)) {
      expect(value).toMatch(TOKEN);
      expect(value).not.toMatch(/--(gain|loss|semantic-)/);
    }
    expect(seriesColor("short")).toBe("hsl(var(--chart-1))");
    expect(seriesColor("price")).toBe("hsl(var(--chart-2))");
    expect(seriesColor("series", 8)).toBe("hsl(var(--chart-1))");
    expect(INDICATOR_COLORS.shortAverage).toBe(seriesColor("short"));
    expect(INDICATOR_COLORS.sma20).not.toBe(seriesColor("short"));

    setLook(null);
    expect(seriesColor("short")).toBe("#D16A47");
    expect(chartTheme.axis).toBe("hsl(var(--muted-foreground))");
  });

  it("paints the divergence pair in the chart-1 and chart-4 tokens", () => {
    expect(regionPaint("bearish", "uplift")).toEqual({ cssFill: "hsl(var(--chart-1) / 0.12)" });
    expect(regionPaint("bullish", "uplift")).toEqual({ cssFill: "hsl(var(--chart-4) / 0.12)" });
  });
});

describe("readoutSentiment (the uplift's direction rule)", () => {
  const d = (tone: ReadoutDelta["tone"], colored: boolean) => ({ tone, colored });
  it("reads a price rise as gain and short interest the other way round; flat is flat", () => {
    expect(readoutSentiment(d("up", true))).toBe("gain");
    expect(readoutSentiment(d("down", true))).toBe("loss");
    expect(readoutSentiment(d("up", false))).toBe("loss");
    expect(readoutSentiment(d("down", false))).toBe("gain");
    expect(readoutSentiment(d("flat", false))).toBe("flat");
    expect(readoutSentiment(d("flat", true))).toBe("flat");
  });
});

describe("ChartReadoutStrip in the uplift", () => {
  it("colours a percentage-point change by the short rule and keeps its glyph", () => {
    setLook("uplift");
    const change: ReadoutDelta = { value: 0.21, text: "+0.21 pp", tone: "up", colored: false };
    const fall: ReadoutDelta = { value: -3.1, text: `${MINUS}3.1%`, tone: "down", colored: true };
    const model: ReadoutModel = {
      state: "latest",
      headline: "Latest · 9 Oct 2026",
      entries: [
        { id: "short", label: "Short %", color: "#D16A47", value: "3.20%", change, dateNote: null, ohlc: null },
        { id: "price", label: "Price", color: "#3b82f6", value: "$43.21", change: fall, dateNote: null, ohlc: null },
      ],
    };
    const { container } = render(
      <ChartReadoutStrip model={model} width={400} height={60} pinned={false} onRelease={jest.fn()} />,
    );
    const pp = within(container).getByText("+0.21 pp").closest("[data-readout-change]")!;
    expect(pp.getAttribute("data-sentiment")).toBe("loss");
    expect(pp).toHaveClass("text-loss");
    expect(pp.textContent).toBe("▲ +0.21 pp");
    const price = within(container).getByText(`${MINUS}3.1%`).closest("[data-readout-change]")!;
    expect(price.getAttribute("data-sentiment")).toBe("loss");
  });
});

describe("StockChart in the uplift", () => {
  it("shades divergence from the series tokens, never a fixed red or green", () => {
    setLook("uplift");
    const series: ChartSeriesSpec[] = [
      {
        id: "s",
        label: "S",
        color: seriesColor("price"),
        axis: "left",
        kind: "line",
        points: Array.from({ length: 10 }, (_, i) => ({ t: T0 + i * DAY, v: 10 + i })),
      },
    ];
    const { container } = render(
      <StockChartInner
        width={600}
        height={300}
        series={series}
        regions={[
          { start: T0 + 2 * DAY, end: T0 + 4 * DAY, tone: "bearish" },
          { start: T0 + 6 * DAY, end: T0 + 8 * DAY, tone: "bullish" },
        ]}
      />,
    );
    expect(container.querySelector("rect[style*='--chart-1']")).not.toBeNull();
    expect(container.querySelector("rect[style*='--chart-4']")).not.toBeNull();
    expect(container.innerHTML).not.toMatch(/#ef4444|#22c55e|--gain|--loss/);
  });
});
