import { treemapTileTone } from "../treemap-tooltip";

describe("treemapTileTone", () => {
  it("colours a level on the heat ramp, hotter for more shorted, never green or red", () => {
    expect(treemapTileTone(1.5, "level").fill).toBe("fill-heat-0");
    expect(treemapTileTone(5, "level").fill).toBe("fill-heat-2");
    expect(treemapTileTone(12, "level").fill).toBe("fill-heat-4");
    for (const v of [0, 1, 3, 6, 9, 20]) {
      expect(treemapTileTone(v, "level").fill).not.toMatch(/gain|loss/);
    }
  });

  it("reads a rise in short interest as loss and a fall as gain (the direction rule)", () => {
    expect(treemapTileTone(15, "change").fill).toBe("fill-tm-loss-2");
    expect(treemapTileTone(-15, "change").fill).toBe("fill-tm-gain-2");
    expect(treemapTileTone(45, "change").fill).toBe("fill-tm-loss-3");
    expect(treemapTileTone(-5, "change").fill).toBe("fill-tm-gain-1");
  });

  it("calls a small change flat", () => {
    expect(treemapTileTone(0, "change").fill).toBe("fill-tm-flat");
    expect(treemapTileTone(-1.2, "change").fill).toBe("fill-tm-flat");
  });

  it("puts the ramp's own ink on its strongest step", () => {
    expect(treemapTileTone(45, "change").ink).toBe("fill-tm-ink");
    expect(treemapTileTone(5, "change").ink).toBe("fill-foreground");
    expect(treemapTileTone(12, "level").ink).toBe("fill-heat-ink");
  });
});
