import { NotAvailable } from "~/@/components/ui/pending";
import { formatDay, formatDayYear, formatPercent } from "~/@/lib/format-figures";
import { decimalsFor, formatPrice } from "~/@/lib/og/chart-image";
import { cn } from "~/@/lib/utils";

import {
  dateTickIndices,
  finiteValues,
  firstIndex,
  gapAreaPath,
  gapLinePath,
  lastIndex,
  niceTicks,
  paneScale,
  slotX,
  valueDomain,
  type Domain,
  type Series,
} from "./static-series";

export interface PriceShortPanelProps {
  code: string;
  name: string;
  /** One ISO date (YYYY-MM-DD) per session; every series below has one value per date. */
  dates: readonly string[];
  /** Close in A$; null is a session with no price. */
  price: readonly (number | null)[];
  /** Reported short interest in percent of issued capital; null is a session with no report. */
  short: readonly (number | null)[];
  /** Shares traded; omit or pass null for no volume pane. */
  volume?: readonly (number | null)[] | null;
  /** Price pane height in px. Default 170. */
  priceHeight?: number;
  /** Short interest pane height in px. Default 150. */
  shortHeight?: number;
  className?: string;
}

/** The drawing's own width. The SVG stretches it to the box; pane heights are px, so only x scales. */
const VB_W = 1000;
const VOLUME_H = 40;
const GAP = 12;
const TOP = 6;
const GUTTER = "3.5rem"; // the right-hand label column, w-14

const COMPACT = new Intl.NumberFormat("en-AU", { notation: "compact", maximumFractionDigits: 1 });

interface Pane {
  key: "price" | "volume" | "short";
  top: number;
  height: number;
}

/**
 * Price, volume and short interest for one stock, stacked on one date axis
 * (never two y axes on one pane), drawn once on the server as a static SVG.
 *
 * The SVG stretches to the width it is given while its pane heights stay in
 * pixels, and every label is HTML laid over it, so the type stays the same
 * size from a 360px phone to a 720px column. A null value is a gap in its
 * line. The figure is one image to a screen reader, named by a sentence with
 * the first and last price and short interest and their dates.
 */
export function PriceShortPanel({
  code,
  name,
  dates,
  price,
  short,
  volume,
  priceHeight = 170,
  shortHeight = 150,
  className,
}: PriceShortPanelProps) {
  const n = dates.length;
  const hasVolume = !!volume && finiteValues(volume).some((v) => v > 0);

  const panes: Pane[] = [];
  let y = TOP;
  panes.push({ key: "price", top: y, height: priceHeight });
  y += priceHeight + GAP;
  if (hasVolume) {
    panes.push({ key: "volume", top: y, height: VOLUME_H });
    y += VOLUME_H + GAP;
  }
  panes.push({ key: "short", top: y, height: shortHeight });
  y += shortHeight;
  const plotH = y + 2;

  const x = slotX(n, VB_W);
  const xPct = (i: number) => (n > 0 ? (i + 0.5) / n : 0.5);

  const priceDomain = valueDomain(finiteValues(price), { padFraction: 0.1 });
  const shortDomain = valueDomain(finiteValues(short), { padFraction: 0.1, floorAtZero: true });
  const volMax = hasVolume ? Math.max(...finiteValues(volume)) : 0;

  const pricePane = panes.find((p) => p.key === "price")!;
  const shortPane = panes.find((p) => p.key === "short")!;
  const volumePane = panes.find((p) => p.key === "volume");

  const summary = describe(code, name, dates, price, short);
  const labels: Label[] = [];
  const grid: number[] = [];

  const priceY = priceDomain ? paneScale(priceDomain, pricePane.top, pricePane.height) : null;
  if (priceDomain && priceY) {
    const { values, step } = ticks(priceDomain, 4);
    for (const t of values) {
      grid.push(priceY(t));
      labels.push({ y: priceY(t), text: `$${t.toFixed(decimalsFor(step))}` });
    }
  }
  const shortY = shortDomain ? paneScale(shortDomain, shortPane.top, shortPane.height) : null;
  if (shortDomain && shortY) {
    const { values, step } = ticks(shortDomain, 3);
    for (const t of values) {
      grid.push(shortY(t));
      labels.push({ y: shortY(t), text: `${t.toFixed(decimalsFor(step))}%` });
    }
  }
  if (volumePane && volMax > 0) {
    labels.push({ y: volumePane.top + 6, text: COMPACT.format(volMax) });
  }

  const lastPrice = lastIndex(price);
  const lastShort = lastIndex(short);
  // A tick label the latest-value label would sit on is left out; the grid line stays.
  const endYs = [
    priceY && lastPrice >= 0 ? priceY(price[lastPrice]!) : null,
    shortY && lastShort >= 0 ? shortY(short[lastShort]!) : null,
  ].filter((v): v is number => v !== null);
  const tickLabels = labels.filter((l) => endYs.every((ey) => Math.abs(ey - l.y) >= 14));

  return (
    <figure className={cn("m-0 grid min-w-0 gap-2", className)}>
      <Legend hasVolume={hasVolume} />
      <div role="img" aria-label={summary} className="relative w-full" style={{ height: plotH + 22 }}>
        <svg
          aria-hidden="true"
          className="absolute left-0 top-0 block overflow-visible"
          style={{ width: `calc(100% - ${GUTTER})`, height: plotH }}
          viewBox={`0 0 ${VB_W} ${plotH}`}
          preserveAspectRatio="none"
          focusable="false"
        >
          {grid.map((gy, i) => (
            <line
              key={i}
              x1={0}
              x2={VB_W}
              y1={gy}
              y2={gy}
              className="stroke-chart-grid"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ))}

          {priceDomain && priceY ? (
            <>
              <path
                d={gapAreaPath(price, x, priceY, pricePane.top + pricePane.height)}
                className="fill-chart-2/10"
              />
              <path
                d={gapLinePath(price, x, priceY)}
                className="fill-none stroke-chart-2"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            </>
          ) : null}

          {volumePane && volMax > 0
            ? volume!.map((v, i) =>
                typeof v === "number" && Number.isFinite(v) && v > 0 ? (
                  <rect
                    key={i}
                    x={x(i) - (VB_W / n) * 0.3}
                    width={(VB_W / n) * 0.6}
                    y={volumePane.top + volumePane.height - (v / volMax) * volumePane.height}
                    height={(v / volMax) * volumePane.height}
                    className="fill-chart-8/50"
                  />
                ) : null,
              )
            : null}

          {shortDomain && shortY ? (
            <>
              <path d={gapAreaPath(short, x, shortY, shortPane.top + shortPane.height)} className="fill-chart-1/15" />
              <path
                d={gapLinePath(short, x, shortY)}
                className="fill-none stroke-chart-1"
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            </>
          ) : null}

          {/* The panes' baselines. */}
          {panes.map((p) => (
            <line
              key={p.key}
              x1={0}
              x2={VB_W}
              y1={p.top + p.height}
              y2={p.top + p.height}
              className="stroke-border"
              strokeWidth={1}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </svg>

        {/* Tick labels in the right-hand column. */}
        {tickLabels.map((l, i) => (
          <span
            key={i}
            aria-hidden="true"
            className="absolute right-0 w-14 -translate-y-1/2 pl-2 font-mono text-[11px] leading-none text-chart-axis tabular-nums"
            style={{ top: l.y }}
          >
            {l.text}
          </span>
        ))}

        {/* The latest value of each line, on top of the ticks. */}
        {priceY && lastPrice >= 0 ? (
          <EndLabel y={priceY(price[lastPrice]!)} tone="border-chart-2" text={formatPrice(price[lastPrice]!)} />
        ) : null}
        {shortY && lastShort >= 0 ? (
          <EndLabel
            y={shortY(short[lastShort]!)}
            tone="border-chart-1"
            text={formatPercent(short[lastShort]!, 2)}
          />
        ) : null}

        {/* A pane with nothing to draw says so. */}
        {!priceDomain ? <EmptyPane pane={pricePane} reason="No prices for this period" /> : null}
        {!shortDomain ? <EmptyPane pane={shortPane} reason="No short positions reported in this period" /> : null}

        {/* The shared date axis. */}
        {dateTickIndices(n, 4).map((i, k, all) => (
          <span
            key={i}
            aria-hidden="true"
            className={cn(
              "absolute whitespace-nowrap font-mono text-[11px] leading-4 text-chart-axis",
              k === 0 ? "" : k === all.length - 1 ? "-translate-x-full" : "-translate-x-1/2",
            )}
            style={{
              top: plotH + 6,
              left: k === 0 ? 0 : k === all.length - 1 ? `calc(100% - ${GUTTER})` : `calc((100% - ${GUTTER}) * ${xPct(i)})`,
            }}
          >
            {formatDay(dates[i]!)}
          </span>
        ))}
      </div>
      <figcaption className="sr-only">
        Price is the daily close in Australian dollars{hasVolume ? ", volume is shares traded" : ""} and short
        interest is reported short positions as a share of issued capital, on one date axis. A gap in a line is a
        day with no figure.
      </figcaption>
    </figure>
  );
}

interface Label {
  y: number;
  text: string;
}

/** Round-number ticks inside the domain, and the step that says how many decimals they need ("$80", "12.5%"). */
function ticks(domain: Domain, target: number): { values: number[]; step: number } {
  const { values, step } = niceTicks(domain, target);
  return { values: values.filter((v) => v >= domain.min && v <= domain.max), step };
}

function EndLabel({ y, tone, text }: { y: number; tone: string; text: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "absolute right-0 z-10 w-14 -translate-y-1/2 rounded-sm border bg-card px-1 py-0.5 text-center font-mono text-[11px] font-medium leading-none text-foreground tabular-nums",
        tone,
      )}
      style={{ top: y }}
    >
      {text}
    </span>
  );
}

function EmptyPane({ pane, reason }: { pane: Pane; reason: string }) {
  return (
    <div
      className="absolute left-0 flex items-center justify-center text-xs text-muted-foreground"
      style={{ top: pane.top, height: pane.height, width: `calc(100% - ${GUTTER})` }}
    >
      <NotAvailable reason={reason} />
    </div>
  );
}

function Legend({ hasVolume }: { hasVolume: boolean }) {
  const key = "inline-flex items-center gap-1.5";
  return (
    <div aria-hidden="true" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
      <span className={key}>
        <span className="h-0.5 w-3 rounded-full bg-chart-2" />
        Price (A$)
      </span>
      {hasVolume ? (
        <span className={key}>
          <span className="h-2 w-1.5 rounded-[1px] bg-chart-8/50" />
          Volume
        </span>
      ) : null}
      <span className={key}>
        <span className="h-0.5 w-3 rounded-full bg-chart-1" />
        Short interest (%)
      </span>
    </div>
  );
}

/** The figure's spoken summary: the first and last price and short interest, each with its own date. */
export function describe(
  code: string,
  name: string,
  dates: readonly string[],
  price: Series,
  short: Series,
): string {
  const head =
    dates.length > 0
      ? `${code}, ${name}: price and short interest from ${formatDayYear(dates[0]!)} to ${formatDayYear(dates[dates.length - 1]!)}.`
      : `${code}, ${name}: no sessions to draw.`;
  const span = (values: Series, fmt: (v: number) => string, what: string, none: string) => {
    const a = firstIndex(values);
    const b = lastIndex(values);
    if (a < 0) return none;
    if (a === b) return `${what} ${fmt(values[a]!)} on ${formatDayYear(dates[a]!)}.`;
    return `${what} ${fmt(values[a]!)} on ${formatDayYear(dates[a]!)}, ${fmt(values[b]!)} on ${formatDayYear(dates[b]!)}.`;
  };
  return [
    head,
    span(price, formatPrice, "Price", "No prices in the period."),
    span(short, (v) => formatPercent(v, 2), "Short interest", "No short positions reported in the period."),
  ].join(" ");
}

export default PriceShortPanel;
