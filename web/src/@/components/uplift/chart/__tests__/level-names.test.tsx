import { render } from "@testing-library/react";
import { StackedChart } from "../stacked-chart";

const DAY = 86_400_000;
const start = Date.UTC(2026, 0, 1);
const end = start + 249 * DAY;
const price = Array.from({ length: 250 }, (_, i) => ({ t: start + i * DAY, v: 20 + (i % 5) }));

// jsdom lays nothing out, so the chart is told its width.
let width = 1100;
beforeAll(() => {
  jest.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => width);
  global.ResizeObserver = class {
    constructor(private readonly tell: () => void) {}
    observe() {
      this.tell();
    }
    unobserve() {
      return undefined;
    }
    disconnect() {
      return undefined;
    }
  } as unknown as typeof ResizeObserver;
});

const line = (value: number, label: string) => ({ axis: "left" as const, value, label, color: "#000" });

/** Where each name is, its width estimated from below: a glyph of this type is about 6px wide. */
function names(levels: [number, string][], base = { low: 16, high: 30, days: 40 }) {
  const { container } = render(
    <StackedChart
      code="BHP"
      label="BHP"
      price={price}
      short={[]}
      volume={price.map(({ t }) => ({ t, v: 1000 }))}
      levels={levels.map(([value, label]) => line(value, label))}
      bands={[
        { axis: "left", low: base.low, high: base.high, from: end - base.days * DAY, to: end, color: "#00f", label: "Base" },
      ]}
      markers={[{ t: end, label: "Breakout 7 Sept", color: "#f90" }]}
    />,
  );
  return Array.from(container.querySelectorAll(".sh-sc-level-label, .sh-sc-event-label")).map((name) => {
    const text = name.textContent!;
    const x = Number(name.getAttribute("x"));
    const left = name.getAttribute("text-anchor") === "end" ? x - text.length * 6 : x;
    return { text, left, right: left + text.length * 6, y: Number(name.getAttribute("y")) };
  });
}

function overprinted(list: ReturnType<typeof names>) {
  return list.flatMap((a, i) =>
    list
      .slice(i + 1)
      .filter((b) => a.left < b.right && b.left < a.right && Math.abs(a.y - b.y) < 12)
      .map((b) => `${a.text} / ${b.text}`),
  );
}

// A pivot is the top of its base, so a high or a close beside it dropped onto the word "Base".
test.each([
  ["a wide screen", 1100],
  ["the panel beside the signals", 335],
  ["a phone", 310],
])("no name is printed over another on %s", (_, on) => {
  width = on;
  for (const close of [30.2, 30, 29.5, 28, 26]) {
    const found = names([
      [30, "Pivot $30.00"],
      [close, `52-week high $${close.toFixed(2)}`],
      [close - 0.4, `Close $${(close - 0.4).toFixed(2)}`],
    ]);
    expect(overprinted(found)).toEqual([]);
  }
});

test("the names of a narrow base stay left of the axis", () => {
  width = 310;
  const found = names([[30, "Pivot $30.00"]], { low: 16, high: 30, days: 4 });
  expect(found.map(({ text }) => text)).toContain("Base");
  for (const { right } of found) expect(right).toBeLessThanOrEqual(310 - 48);
});

test("names at the foot of the price stay off the volume under it", () => {
  width = 310;
  const found = names([
    [20.3, "SMA 50 $20.30"],
    [20.2, "SMA 150 $20.20"],
    [20.1, "SMA 200 $20.10"],
    [20, "SMA 200 a month ago $20.00"],
    [19.9, "52-week low $19.90"],
  ], { low: 20, high: 24, days: 4 });
  // Alone with its volume the price has the first 214px (stacked-chart.tsx, `panes`).
  for (const { y } of found) expect(y).toBeLessThan(214);
  expect(overprinted(found)).toEqual([]);
});
