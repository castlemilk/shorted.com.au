/** @jest-environment node */
import type { StrategyCardProps } from "~/@/components/picks/strategy-card";
import type { StrategyDef } from "~/@/lib/strategies/types";
import { OWN_STRATEGY, strategyTerms, strategyTiles } from "../strategies";

const card = (slug: string): StrategyCardProps => ({
  slug,
  name: slug,
  author: "",
  tagline: "",
  counts: null,
  leaders: [],
});
const definition = (id: string, holdingPeriod: string, rules: number) =>
  ({ id, metadata: { holdingPeriod }, rules: Array.from({ length: rules }, () => ({})) }) as unknown as StrategyDef;

describe("strategyTiles", () => {
  it("puts Shorted's own strategy apart and keeps the others in order", () => {
    const { own, others } = strategyTiles(
      [card("canslim"), card(OWN_STRATEGY), card("quality-compounders")],
      [definition("canslim", "Months", 7), null, undefined],
    );
    expect(own).toMatchObject({ slug: OWN_STRATEGY, hold: "", rules: 0 });
    expect(others.map(({ slug, hold, rules }) => [slug, hold, rules])).toEqual([
      ["canslim", "Months", 7],
      ["quality-compounders", "", 0],
    ]);
  });
});

describe("strategyTerms", () => {
  it("says only what is known", () => {
    expect(strategyTerms({ hold: "Days to weeks", rules: 6 })).toBe("Hold for days to weeks. 6 rules.");
    expect(strategyTerms({ hold: "", rules: 1 })).toBe("1 rule.");
    expect(strategyTerms({ hold: "", rules: 0 })).toBe("");
  });
});
