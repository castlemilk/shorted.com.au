/** @jest-environment node */
import { SCATTER_PAD, placeShortsPrice } from "../shorts-price";

describe("placeShortsPrice", () => {
  const item = (code: string, x: number, y: number, size: number) => ({ code, name: code, x, y, size });
  const frame = { width: 600, height: 400 };
  const { dots, x, y } = placeShortsPrice(
    [item("PLS", -5, 8, 12), item("WTC", 4, 33, 15), item("NXT", 0.3, 48, 15), item("DVP", 2, -6, 9)],
    frame,
  );

  it("marks only the stocks whose shorts and price both rose, and draws them first", () => {
    expect(dots.map(({ code, marked }) => [code, marked])).toEqual([
      ["WTC", true],
      ["NXT", true],
      ["PLS", false],
      ["DVP", false],
    ]);
  });

  it("keeps every dot inside the plot, with zero on both axes", () => {
    for (const { cx, cy, r } of dots) {
      expect(cx - r).toBeGreaterThan(SCATTER_PAD.left);
      expect(cx + r).toBeLessThan(frame.width);
      expect(cy - r).toBeGreaterThan(0);
      expect(cy + r).toBeLessThan(frame.height - SCATTER_PAD.bottom);
    }
    expect(x.ticks).toContain(0);
    expect(y.ticks).toContain(0);
  });

  it("does not write one code over another", () => {
    const { dots: same } = placeShortsPrice([item("AAA", 1, 1, 5), item("BBB", 1.01, 1, 5)], frame);
    const labels = same.flatMap(({ label }) => (label ? [`${label.x},${label.y}`] : []));
    expect(new Set(labels).size).toBe(labels.length);
  });
});
