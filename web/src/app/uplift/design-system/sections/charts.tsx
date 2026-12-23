import { PriceShortPanel } from "~/@/components/charts/price-short-panel";
import {
  SAMPLE_PANEL_DATES,
  SAMPLE_PANEL_PRICE,
  SAMPLE_PANEL_SHORT,
  SAMPLE_PANEL_SHORT_SPARSE,
  SAMPLE_PANEL_VOLUME,
} from "~/@/components/charts/__fixtures__/price-short";
import { ShortTreemap } from "~/@/components/shorts/short-treemap";
import { ShortTreemapCard } from "~/@/components/shorts/short-treemap-card";
import {
  SAMPLE_TREEMAP_AS_AT,
  SAMPLE_TREEMAP_FROM,
  SAMPLE_TREEMAP_GROUPS_1M,
  SAMPLE_TREEMAP_GROUPS_3M,
} from "~/@/components/shorts/__fixtures__/treemap-groups";
import type { ShortRowGroup } from "~/@/lib/shorts/rows";

import { Section, Specimen } from "../showcase";

const PERIODS = [
  { period: { key: "1m", label: "1M" }, groups: SAMPLE_TREEMAP_GROUPS_1M, from: SAMPLE_TREEMAP_FROM["1m"], to: SAMPLE_TREEMAP_AS_AT },
  { period: { key: "3m", label: "3M" }, groups: SAMPLE_TREEMAP_GROUPS_3M, from: SAMPLE_TREEMAP_FROM["3m"], to: SAMPLE_TREEMAP_AS_AT },
];

/** Three stocks picked out of the sample: a big tile, one with no comparable change, and one too small to print on. */
const EDGE_GROUPS: readonly ShortRowGroup[] = [
  {
    name: "Materials",
    href: "/industry/materials",
    rows: SAMPLE_TREEMAP_GROUPS_3M.flatMap((g) => g.rows).filter((r) => ["LYC", "GMD", "ILU", "RIO"].includes(r.code)),
  },
  {
    name: "Energy",
    href: "/industry/energy",
    rows: SAMPLE_TREEMAP_GROUPS_3M.flatMap((g) => g.rows).filter((r) => ["PDN", "SMR"].includes(r.code)),
  },
];

/** The charts part of /design-system. Each component the kit gains is drawn here. */
export function ChartsSection() {
  return (
    <>
      <Section
        id="treemap"
        title="Short interest treemap"
        intro="Area is short interest; colour is the change over the period (a rise red, a fall green, flat when it prints as 0.00) or the level. Every tile links to its stock and every group label to its industry. Sample data."
      >
        <Specimen name="ShortTreemapCard" note="components/shorts/short-treemap-card.tsx; switch Change and Level, and 1M and 3M">
          <ShortTreemapCard
            className="w-full"
            title="Short interest by industry"
            subtitle="The 52 most shorted stocks in the sample, sized by short interest"
            periods={PERIODS}
            defaultPeriod="3m"
          />
        </Specimen>
        <Specimen name="ShortTreemap colour=level" note="the heat ramp; no change line on the tiles">
          <div className="w-full rounded-xl border bg-card p-4 shadow-highlight">
            <ShortTreemap groups={SAMPLE_TREEMAP_GROUPS_3M} colour="level" height={360} label="Short interest by industry, by level" />
          </div>
        </Specimen>
        <Specimen
          name="Edge tiles"
          note="GMD has no comparable change (hatched, n/a); ILU rounds to 0.00 (flat); SMR is too small to print on"
        >
          <div className="w-full max-w-[34rem] rounded-xl border bg-card p-4 shadow-highlight">
            <ShortTreemap
              groups={EDGE_GROUPS}
              colour="change"
              height={240}
              changeLabel="since 11 Sep"
              label="Edge cases of the short interest treemap"
            />
          </div>
        </Specimen>
      </Section>

      <Section
        id="price-short-panel"
        title="Price and short interest panel"
        intro="A static SVG drawn on the server: price, volume and short interest stacked on one date axis, never two y axes. A missing value is a gap. Sample data."
      >
        <Specimen name="PriceShortPanel" note="components/charts/price-short-panel.tsx; a halted session, short reports missing">
          <div className="w-full max-w-[45rem] rounded-xl border bg-card p-6 shadow-highlight">
            <PriceShortPanel
              code="WTC"
              name="WiseTech Global"
              dates={SAMPLE_PANEL_DATES}
              price={SAMPLE_PANEL_PRICE}
              short={SAMPLE_PANEL_SHORT}
              volume={SAMPLE_PANEL_VOLUME}
            />
          </div>
        </Specimen>
        <Specimen name="PriceShortPanel at 360px" note="no volume; a sparse short series with a lone report">
          <div className="w-[22.5rem] max-w-full rounded-xl border bg-card p-4 shadow-highlight">
            <PriceShortPanel
              code="WTC"
              name="WiseTech Global"
              dates={SAMPLE_PANEL_DATES}
              price={SAMPLE_PANEL_PRICE}
              short={SAMPLE_PANEL_SHORT_SPARSE}
              priceHeight={140}
              shortHeight={120}
            />
          </div>
        </Specimen>
        <Specimen name="PriceShortPanel, no prices" note="a pane with nothing to draw says n/a, never a flat line at 0">
          <div className="w-full max-w-[45rem] rounded-xl border bg-card p-6 shadow-highlight">
            <PriceShortPanel
              code="WTC"
              name="WiseTech Global"
              dates={SAMPLE_PANEL_DATES}
              price={SAMPLE_PANEL_PRICE.map(() => null)}
              short={SAMPLE_PANEL_SHORT}
              priceHeight={110}
            />
          </div>
        </Specimen>
      </Section>
    </>
  );
}
