"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { ParentSize } from "~/@/components/charts/parent-size";
import { Delta } from "~/@/components/ui/delta";
import { NotAvailable } from "~/@/components/ui/pending";
import { directionOf, formatDayYear, formatPercent, formatSigned } from "~/@/lib/format-figures";
import { industryLabel } from "~/@/lib/industry-placeholder";
import type { ShortRow, ShortRowGroup } from "~/@/lib/shorts/rows";
import { stockTabHref } from "~/@/lib/stocks/stock-tabs";
import { cn } from "~/@/lib/utils";

import {
  CHANGE_DECIMALS,
  changeStep,
  fitTile,
  layoutGroups,
  levelStep,
  type ChangeStep,
  type Placed,
  type Rect,
} from "./treemap-layout";

/** What a tile's colour says: the change over the period, or the level of short interest. */
export type TreemapColour = "change" | "level";

export interface ShortTreemapProps {
  groups: readonly ShortRowGroup[];
  colour: TreemapColour;
  /** The map's height in px. Fixed, so nothing below it moves when the tiles arrive. Default 520. */
  height?: number;
  /** The map's accessible name. */
  label: string;
  /** What the change is measured over, as read after the figure: "since 12 Sep". Default "over the period". */
  changeLabel?: string;
  className?: string;
}

/** The tile border, which draws the gap between tiles in the card's colour. */
const BORDER = 2;

const GLYPH = { up: "\u25B2", down: "\u25BC", flat: "\u25AC" } as const;
const SPOKEN = { up: "up", down: "down", flat: "unchanged" } as const;

const RISE_FILL = {
  1: "bg-tm-loss-1 text-foreground",
  2: "bg-tm-loss-2 text-foreground",
  3: "bg-tm-loss-3 text-tm-ink",
} as const;
const FALL_FILL = {
  1: "bg-tm-gain-1 text-foreground",
  2: "bg-tm-gain-2 text-foreground",
  3: "bg-tm-gain-3 text-tm-ink",
} as const;
const LEVEL_FILL = [
  "bg-heat-0 text-foreground",
  "bg-heat-1 text-foreground",
  "bg-heat-2 text-foreground",
  "bg-heat-3 text-foreground",
  "bg-heat-4 text-heat-ink",
] as const;

/** The fill and ink of a tile. A rise in short interest takes the loss ramp, a fall the gain ramp. */
export function tileFill(colour: TreemapColour, row: Pick<ShortRow, "si" | "change">): string {
  if (colour === "level") return LEVEL_FILL[levelStep(row.si)];
  const step: ChangeStep = changeStep(row.change);
  switch (step.kind) {
    case "none":
      return "hatch-empty text-foreground";
    case "flat":
      return "bg-tm-flat text-foreground";
    case "rise":
      return RISE_FILL[step.step];
    case "fall":
      return FALL_FILL[step.step];
  }
}

function changeText(change: number | null): string {
  if (change === null || !Number.isFinite(change)) return "n/a";
  return `${GLYPH[directionOf(change, CHANGE_DECIMALS)]} ${formatSigned(change, CHANGE_DECIMALS)} pp`;
}

/** The tile's accessible name: every figure the tile and its tooltip show. */
export function tileName(row: ShortRow, changeLabel: string): string {
  const parts = [row.code, row.name, `${formatPercent(row.si, 2)} short on ${formatDayYear(row.date)}`];
  if (row.change === null || !Number.isFinite(row.change)) {
    parts.push(`no comparable change${row.changeNote ? ` (${row.changeNote})` : ""}`);
  } else {
    const dir = directionOf(row.change, CHANGE_DECIMALS);
    parts.push(
      dir === "flat"
        ? `unchanged ${changeLabel}`
        : `${SPOKEN[dir]} ${formatSigned(row.change, CHANGE_DECIMALS).replace(/^[+\u2212]/, "")} pp ${changeLabel}`,
    );
  }
  return parts.join(", ");
}

interface Active {
  key: string;
  row: ShortRow;
  rect: Rect;
}

/**
 * Short interest by industry as a squarified treemap: a tile's area is its
 * short interest, its colour the change over the period (a rise in the loss
 * ramp, a fall in the gain ramp, hatched when there is no comparable figure)
 * or the level. Every tile is a link to its stock; a group's label links to
 * its industry page.
 *
 * Measured in the browser inside a box of fixed height, so the page does not
 * move when the tiles are laid out. A tile prints its code, its figure and its
 * change only as far as they fit whole; the tooltip (on hover and on focus)
 * and the link's name carry every figure.
 */
export function ShortTreemap({
  groups,
  colour,
  height = 520,
  label,
  changeLabel = "over the period",
  className,
}: ShortTreemapProps) {
  return (
    <div className={cn("relative w-full", className)} style={{ height }}>
      <ParentSize debounceTime={120}>
        {({ width }) =>
          width > 0 ? (
            <TreemapBody
              groups={groups}
              colour={colour}
              width={width}
              height={height}
              label={label}
              changeLabel={changeLabel}
            />
          ) : (
            <div aria-hidden="true" className="size-full animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
          )
        }
      </ParentSize>
    </div>
  );
}

function TreemapBody({
  groups,
  colour,
  width,
  height,
  label,
  changeLabel,
}: {
  groups: readonly ShortRowGroup[];
  colour: TreemapColour;
  width: number;
  height: number;
  label: string;
  changeLabel: string;
}) {
  const [active, setActive] = useState<Active | null>(null);

  const laid = useMemo(
    () =>
      layoutGroups(
        groups.map((group) => ({ group, items: group.rows.map((row) => ({ item: row, value: row.si })) })),
        { x: 0, y: 0, w: width, h: height },
      ),
    [groups, width, height],
  );

  // A tooltip shown on hover or focus is dismissed with Escape (WCAG 1.4.13).
  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setActive(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active]);

  if (laid.length === 0) {
    return (
      <div className="flex size-full items-center justify-center rounded-lg bg-sunken text-sm text-muted-foreground">
        No short positions to draw.
      </div>
    );
  }

  return (
    <div className="relative size-full" onMouseLeave={() => setActive(null)}>
      <div role="list" aria-label={label} className="relative size-full overflow-hidden rounded-lg">
        {laid.map((g) => (
          <div
            key={g.group.name}
            role="listitem"
            className="absolute border border-card"
            style={{ left: g.x, top: g.y, width: g.w, height: g.h }}
          >
            {g.header > 0 ? <GroupLabel group={g.group} /> : null}
            <div role="list" aria-label={g.group.name}>
              {g.tiles.map((t) => (
                <Tile
                  key={t.item.code}
                  tile={t}
                  origin={g}
                  colour={colour}
                  changeLabel={changeLabel}
                  onShow={setActive}
                  onHide={() => setActive(null)}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      {active ? <TileTooltip active={active} width={width} height={height} changeLabel={changeLabel} /> : null}
    </div>
  );
}

function GroupLabel({ group }: { group: ShortRowGroup }) {
  const className =
    "absolute left-2 right-2 top-[3px] block truncate font-mono text-kicker uppercase leading-[14px] text-muted-foreground";
  if (!group.href) return <span className={className}>{group.name}</span>;
  return (
    <Link
      href={group.href}
      prefetch={false}
      className={cn(
        className,
        "rounded-sm no-underline transition-colors duration-fast hover:text-foreground focus-visible:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
      )}
    >
      {group.name}
    </Link>
  );
}

function Tile({
  tile,
  origin,
  colour,
  changeLabel,
  onShow,
  onHide,
}: {
  tile: Placed<ShortRow>;
  origin: Rect;
  colour: TreemapColour;
  changeLabel: string;
  onShow: (active: Active) => void;
  onHide: () => void;
}) {
  const row = tile.item;
  const si = formatPercent(row.si, 1);
  const change = colour === "change" ? changeText(row.change) : null;
  const fit = fitTile(tile.w - 2 * BORDER, tile.h - 2 * BORDER, { code: row.code, si, change });
  const large = fit.size === "large";
  const show = () => onShow({ key: row.code, row, rect: tile });

  return (
    <div
      role="listitem"
      className="absolute"
      style={{ left: tile.x - origin.x - 1, top: tile.y - origin.y - 1, width: tile.w, height: tile.h }}
    >
      <Link
        href={stockTabHref(row.code, "overview")}
        prefetch={false}
        aria-label={tileName(row, changeLabel)}
        data-step={colour === "change" ? changeStep(row.change).kind : `level-${levelStep(row.si)}`}
        onMouseEnter={show}
        onFocus={show}
        onBlur={onHide}
        className={cn(
          "flex size-full flex-col justify-between overflow-hidden border-2 border-card no-underline",
          "transition-shadow duration-fast hover:ring-2 hover:ring-inset hover:ring-foreground",
          "focus-visible:relative focus-visible:z-10 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-inset focus-visible:ring-foreground",
          large ? "p-2" : "p-1.5",
          tileFill(colour, row),
        )}
      >
        {fit.show >= 1 ? (
          <span aria-hidden="true" className="truncate font-mono text-xs font-semibold leading-4 tracking-[0.02em]">
            {row.code}
          </span>
        ) : null}
        {fit.show >= 2 ? (
          <span aria-hidden="true" className={cn("flex flex-col", large && "gap-0")}>
            <span
              className={cn(
                "font-mono tabular-nums",
                large ? "text-lg font-semibold leading-6" : "text-xs font-medium leading-4",
              )}
            >
              {si}
            </span>
            {fit.show >= 3 && change !== null ? (
              <span className="font-mono text-xs font-medium leading-4 tabular-nums">{change}</span>
            ) : null}
          </span>
        ) : null}
      </Link>
    </div>
  );
}

/** The figures of the hovered or focused tile, placed beside it inside the map. */
function TileTooltip({
  active,
  width,
  height,
  changeLabel,
}: {
  active: Active;
  width: number;
  height: number;
  changeLabel: string;
}) {
  const { row, rect } = active;
  const TIP_W = 232;
  const TIP_H = 112;
  const left = Math.max(4, Math.min(rect.x + rect.w / 2 - TIP_W / 2, width - TIP_W - 4));
  const below = rect.y + rect.h + 6;
  const top = below + TIP_H <= height ? below : Math.max(4, rect.y - TIP_H - 6);

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute z-20 grid gap-1.5 rounded-md border border-border-strong bg-popover p-2.5 text-xs text-popover-foreground shadow-pop"
      style={{ left, top, width: TIP_W }}
    >
      <div className="flex items-baseline gap-2">
        <span className="font-mono text-label font-semibold tracking-[0.02em]">{row.code}</span>
        <span className="truncate text-muted-foreground">{row.name}</span>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-muted-foreground">Short interest</span>
        <span className="font-mono tabular-nums">{formatPercent(row.si, 2)}</span>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-muted-foreground">Change {changeLabel}</span>
        {row.change === null ? (
          <NotAvailable reason={row.changeNote} />
        ) : (
          <Delta value={row.change} decimals={CHANGE_DECIMALS} colourBy="short" />
        )}
      </div>
      <div className="text-muted-foreground">
        {industryLabel(row.industry) || "No industry on record"}, as at {formatDayYear(row.date)}
        {row.change === null && row.changeNote ? `. ${row.changeNote}` : ""}
      </div>
    </div>
  );
}

export default ShortTreemap;
