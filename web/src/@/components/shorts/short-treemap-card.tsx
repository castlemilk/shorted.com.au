"use client";

import { useState, type ReactNode } from "react";

import { ChartCard } from "~/@/components/ui/chart-card";
import { RangePicker } from "~/@/components/ui/range-picker";
import { Segmented } from "~/@/components/ui/segmented";
import { formatDay, formatDayYear } from "~/@/lib/format-figures";
import type { ShortPeriod, ShortRowGroup } from "~/@/lib/shorts/rows";
import { cn } from "~/@/lib/utils";

import { ShortTreemap, type TreemapColour } from "./short-treemap";
import { CHANGE_STEPS, LEVEL_STEPS } from "./treemap-layout";

export interface ShortTreemapPeriod {
  period: ShortPeriod;
  groups: readonly ShortRowGroup[];
  /** ISO date the change is measured from. */
  from: string;
  /** ISO date the change is measured to. */
  to: string;
}

export interface ShortTreemapCardProps {
  title: string;
  subtitle?: ReactNode;
  /** One entry per period the picker offers, in picker order. The picker shows only when there are two or more. */
  periods: readonly ShortTreemapPeriod[];
  /** The period key shown first. Default: the first period. */
  defaultPeriod?: string;
  /** The map's height in px. Default 520. */
  height?: number;
  /** The card's heading level. Default 3. */
  headingLevel?: 2 | 3;
  className?: string;
}

const COLOURS = [
  { value: "change", label: "Change" },
  { value: "level", label: "Level" },
] as const satisfies readonly { value: TreemapColour; label: string }[];

const CHANGE_SWATCHES = [
  "bg-tm-gain-3",
  "bg-tm-gain-2",
  "bg-tm-gain-1",
  "bg-tm-flat",
  "bg-tm-loss-1",
  "bg-tm-loss-2",
  "bg-tm-loss-3",
] as const;
const LEVEL_SWATCHES = ["bg-heat-0", "bg-heat-1", "bg-heat-2", "bg-heat-3", "bg-heat-4"] as const;

/**
 * The home page's treemap card: short interest by industry, coloured by the
 * change over the chosen period or by the level, with the period picker and
 * the colour switch in the card's head and a key under the map.
 */
export function ShortTreemapCard({
  title,
  subtitle,
  periods,
  defaultPeriod,
  height = 520,
  headingLevel,
  className,
}: ShortTreemapCardProps) {
  const [colour, setColour] = useState<TreemapColour>("change");
  const [periodKey, setPeriodKey] = useState<string>(
    defaultPeriod && periods.some((p) => p.period.key === defaultPeriod) ? defaultPeriod : (periods[0]?.period.key ?? ""),
  );
  const current = periods.find((p) => p.period.key === periodKey) ?? periods[0];
  const changeLabel = current ? `since ${formatDay(current.from)}` : "over the period";

  const actions = (
    <>
      <Segmented<TreemapColour> label="Colour by" items={COLOURS} value={colour} onChange={setColour} />
      {periods.length > 1 ? (
        <RangePicker<string>
          label="Change over"
          items={periods.map((p) => ({ value: p.period.key, label: p.period.label }))}
          value={current?.period.key}
          onChange={setPeriodKey}
        />
      ) : null}
    </>
  );

  const footnote = current ? (
    <p className="m-0 text-pretty">
      Size is short interest, as a share of issued capital on {formatDayYear(current.to)}.{" "}
      {colour === "change" ? (
        <>
          Colour is the change in percentage points between {formatDay(current.from)} and {formatDayYear(current.to)}:
          a rise in short interest is red, a fall green. Hatched tiles have no comparable figure for the period.
        </>
      ) : (
        <>Colour is the level of short interest, deeper as more of the company is sold short.</>
      )}{" "}
      Source: ASIC short position reports.
    </p>
  ) : null;

  return (
    <ChartCard
      title={title}
      subtitle={subtitle}
      actions={actions}
      footnote={footnote}
      headingLevel={headingLevel}
      className={className}
    >
      {current ? (
        <div className="grid gap-3">
          <ShortTreemap
            groups={current.groups}
            colour={colour}
            height={height}
            changeLabel={changeLabel}
            label={
              colour === "change"
                ? `${title}: tiles sized by short interest, coloured by the change ${changeLabel}`
                : `${title}: tiles sized and coloured by short interest`
            }
          />
          {colour === "change" ? <ChangeKey /> : <LevelKey />}
        </div>
      ) : (
        <p className="m-0 flex items-center justify-center rounded-lg bg-sunken text-sm text-muted-foreground" style={{ height }}>
          No short positions to draw.
        </p>
      )}
    </ChartCard>
  );
}

/** A row of swatches with a label at each end and the steps between, as text a reader can see. */
function KeyRow({ low, high, steps, children }: { low: string; high: string; steps: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <span>{low}</span>
      <span aria-hidden="true" className="flex overflow-hidden rounded-sm">
        {children}
      </span>
      <span>{high}</span>
      <span className="font-mono tabular-nums">{steps}</span>
    </div>
  );
}

function ChangeKey() {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      <KeyRow
        low="Fall"
        high="Rise"
        steps={`steps at \u00B1${CHANGE_STEPS.join(" and \u00B1")} pp`}
      >
        {CHANGE_SWATCHES.map((swatch) => (
          <span key={swatch} className={cn("h-2.5 w-5", swatch)} />
        ))}
      </KeyRow>
      <span className="flex items-center gap-2 text-xs text-muted-foreground">
        <span aria-hidden="true" className="hatch-empty h-2.5 w-5 rounded-sm" />
        No comparable figure
      </span>
    </div>
  );
}

function LevelKey() {
  return (
    <KeyRow low="Less shorted" high="More shorted" steps={`steps at ${LEVEL_STEPS.join(", ")}%`}>
      {LEVEL_SWATCHES.map((swatch) => (
        <span key={swatch} className={cn("h-2.5 w-5", swatch)} />
      ))}
    </KeyRow>
  );
}

export default ShortTreemapCard;
