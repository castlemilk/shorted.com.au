"use client";

import { memo, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import {
  formatReadoutDate,
  formatReadoutShortDate,
  formatVolume,
  readoutDayKey,
} from "~/@/components/charts/chart-readout";
import type {
  ChartBand,
  ChartLevel,
  ChartMarker,
  ChartPoint,
  ChartRegion,
  OscillatorSpec,
  SeriesIndicator,
} from "~/@/components/charts/types";
import { LABEL_CHAR_PX, clearBaseline } from "~/@/components/charts/chart-levels";
import { cx, fixed, signed } from "../format";
import { Delta, Icon } from "../primitives";
import type { Drawing, DrawTool, PaneId } from "./drawings";
import { INDICATOR_LOOK } from "./indicator-look";
import {
  areaPath,
  extent,
  indexRange,
  lastAtOrBefore,
  linePath,
  nearest,
  niceTicks,
  tickDecimals,
  timeTicks,
  volumeCap,
} from "./scale";

const GAP = 14;
const TOP = 4;
const LEFT = 8;
const AXIS = 24;
const BRUSH = 34;
/** Between the baselines of two names, and the width of one: the type is a little over LABEL_CHAR_PX. */
const LABEL_LINE = 13;
const textWidth = (text: string) => text.length * (LABEL_CHAR_PX + 0.5);
/** One empty list, so an absent one is the same value on every render. */
const NONE: readonly never[] = [];
/** A press that travels less than this is a click. */
const CLICK_PX = 6;

export interface StackedChartProps {
  code: string;
  /** Either may be empty; its pane is then left out. */
  price: readonly ChartPoint[];
  short: readonly ChartPoint[];
  volume: readonly ChartPoint[];
  indicators?: readonly SeriesIndicator[];
  oscillators?: readonly OscillatorSpec[];
  regions?: readonly ChartRegion[];
  /** Reference lines. The left axis is the price pane, the right one the short pane. */
  levels?: readonly ChartLevel[];
  /** Shaded value ranges, a base for example. */
  bands?: readonly ChartBand[];
  /** Sessions marked down the whole chart, a breakout for example. */
  markers?: readonly ChartMarker[];
  candles?: boolean;
  tool?: DrawTool;
  drawings?: readonly Drawing[];
  onDraw?: (drawing: Drawing) => void;
  onRemoveIndicator?: (id: string) => void;
  /** What the chart is, for a reader who cannot see it. */
  label: string;
}

interface Pane {
  id: "price" | "volume" | "short" | "panel";
  top: number;
  height: number;
  panel?: OscillatorSpec;
}

/**
 * Price, volume and short interest as panes on one time axis, one crosshair through all of
 * them. Each keeps a scale of its own, so neither line is read against the other's axis.
 *
 * Pointer: move to read, press to pin, drag to measure and zoom, double click to reset.
 * Keys: arrows step from the pin or the pointer, Home and End jump, Escape releases.
 */
export function StackedChart(props: StackedChartProps) {
  const frame = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(Math.round(element.clientWidth)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={frame} className="sh-sc">
      {width > 60 && <Chart {...props} width={width} />}
    </div>
  );
}

const values = (points: readonly ChartPoint[]) => points.map(({ v }) => v);
const money = (v: number) => `$${v.toFixed(Math.abs(v) < 2 ? 3 : 2)}`;
const percent = (v: number) => `${v.toFixed(2)}%`;

function Chart({
  code,
  price,
  short,
  volume,
  indicators = NONE,
  oscillators = NONE,
  regions = NONE,
  levels = NONE,
  bands = NONE,
  markers = NONE,
  candles = false,
  tool = "cursor",
  drawings = NONE,
  onDraw,
  onRemoveIndicator,
  label,
  width,
}: StackedChartProps & { width: number }) {
  const compact = width < 560;
  const svg = useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = useState<[number, number] | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [pin, setPin] = useState<number | null>(null);
  const [drag, setDrag] = useState<{ from: number; to: number; px: number; held?: boolean } | null>(
    null,
  );
  const [trendFrom, setTrendFrom] = useState<{ pane: PaneId; t: number; value: number } | null>(
    null,
  );

  // Another stock or period: nothing read or zoomed on the old one applies.
  const start = Math.min(price[0]?.t ?? Infinity, short[0]?.t ?? Infinity);
  const end = Math.max(price.at(-1)?.t ?? -Infinity, short.at(-1)?.t ?? -Infinity);
  const [seen, setSeen] = useState(`${code}:${start}`);
  if (seen !== `${code}:${start}`) {
    setSeen(`${code}:${start}`);
    setZoom(null);
    setPin(null);
    setHover(null);
    setDrag(null);
  }
  useEffect(() => {
    setDrag(null);
    setTrendFrom(null);
  }, [tool]);

  /** The series the crosshair and the keys step through. */
  const sessions = price.length ? price : short;
  const [from, to] = zoom ?? [start, end];
  const right = compact ? 48 : 60;
  const plot = Math.max(40, width - LEFT - right);

  const panes = useMemo(() => {
    const main = compact ? 170 : 230;
    const alone = !price.length || !short.length;
    const list: Omit<Pane, "top">[] = [];
    if (price.length) list.push({ id: "price", height: alone ? main + 40 : main });
    if (price.length && volume.length) list.push({ id: "volume", height: compact ? 40 : 52 });
    if (short.length) list.push({ id: "short", height: alone ? main + 40 : compact ? 110 : 150 });
    for (const panel of oscillators) {
      list.push({ id: "panel", panel, height: compact ? 72 : 84 });
    }
    let top = TOP;
    return list.map((pane): Pane => {
      const placed = { ...pane, top };
      top += pane.height + GAP;
      return placed;
    });
  }, [compact, price.length, short.length, volume.length, oscillators]);

  const last = panes.at(-1);
  const bottom = last ? last.top + last.height : TOP;
  const brushTop = bottom + AXIS + 4;
  const height = compact ? bottom + AXIS : brushTop + BRUSH + 4;

  const view = useMemo(
    () =>
      layout({ panes, price, short, volume, indicators, levels, bands, drawings, candles, from, to, plot, compact }),
    [panes, price, short, volume, indicators, levels, bands, drawings, candles, from, to, plot, compact],
  );
  const { x } = view;

  // --- Reading -----------------------------------------------------------
  const at = pin ?? hover;
  const readAt = at ?? to;
  const session = sessions[lastAtOrBefore(sessions, readAt)] ?? sessions.at(-1)!;
  const valueAt = (points: readonly ChartPoint[], t: number) => points[lastAtOrBefore(points, t)];
  const change = (points: readonly ChartPoint[], t: number) => {
    const range = indexRange(points, from, to);
    const first = range && points[range[0]];
    const now = valueAt(points, t);
    return first && now && now.t >= first.t ? { first, now } : null;
  };

  // --- Pointer -----------------------------------------------------------
  const timeAt = (clientX: number) => {
    const box = svg.current!.getBoundingClientRect();
    const px = (clientX - box.left) * (width / box.width);
    const t = from + ((px - LEFT) / plot) * (to - from);
    const range = indexRange(sessions, from, to);
    const i = nearest(sessions, Math.max(from, Math.min(to, t)));
    const index = range ? Math.max(range[0], Math.min(range[1], i)) : i;
    return { px, t: sessions[index]!.t };
  };
  const inBrush = (clientY: number) => {
    const box = svg.current!.getBoundingClientRect();
    return !compact && (clientY - box.top) * (height / box.height) > brushTop - 4;
  };
  const place = (event: PointerEvent, t: number) => {
    const box = svg.current!.getBoundingClientRect();
    const py = (event.clientY - box.top) * (height / box.height);
    const pane = view.scales.find((s) => py >= s.top && py <= s.top + s.height);
    if (!pane) return null;
    return { pane: pane.id, t, value: Math.round(pane.value(py) * 100) / 100 };
  };

  const onPointerDown = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    if (inBrush(event.clientY)) {
      const box = svg.current!.getBoundingClientRect();
      const share = ((event.clientX - box.left) * (width / box.width) - LEFT) / plot;
      const span = to - from;
      const left = Math.max(start, Math.min(end - span, start + share * (end - start) - span / 2));
      if (zoom) setZoom([left, left + span]);
      return;
    }
    const { t, px } = timeAt(event.clientX);
    if (tool === "level" || tool === "trend") {
      const spot = place(event, t);
      if (!spot) return;
      if (tool === "level") onDraw?.({ type: "level", pane: spot.pane, value: spot.value });
      else if (trendFrom?.pane !== spot.pane) setTrendFrom(spot);
      else {
        onDraw?.({
          type: "trend",
          pane: spot.pane,
          from: { t: trendFrom.t, value: trendFrom.value },
          to: { t, value: spot.value },
        });
        setTrendFrom(null);
      }
      return;
    }
    // A finger scrubs; only a mouse, a pen or the measure tool drags out a span.
    if (event.pointerType === "touch" && tool !== "measure") {
      setHover(t);
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    setDrag({ from: t, to: t, px });
  };
  const onPointerMove = (event: PointerEvent<SVGSVGElement>) => {
    if (inBrush(event.clientY) && !drag) return;
    const { t } = timeAt(event.clientX);
    setHover(t);
    if (drag && !drag.held) setDrag({ ...drag, to: t });
  };
  const onPointerUp = (event: PointerEvent<SVGSVGElement>) => {
    if (tool === "level" || tool === "trend" || inBrush(event.clientY)) return;
    const { t, px } = timeAt(event.clientX);
    const moved = drag ? Math.abs(px - drag.px) >= CLICK_PX && drag.from !== t : false;
    if (tool === "measure") {
      setDrag(drag && moved ? { ...drag, to: t, held: true } : null);
      return;
    }
    if (drag && moved) setZoom([Math.min(drag.from, t), Math.max(drag.from, t)]);
    else if (drag ?? event.pointerType === "touch") setPin(pin === t ? null : t);
    setDrag(null);
  };
  const reset = () => {
    setZoom(null);
    setPin(null);
    setDrag(null);
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const range = indexRange(sessions, from, to);
    if (!range) return;
    const now = at === null ? range[1] : nearest(sessions, at);
    const stops: Partial<Record<string, number>> = {
      ArrowLeft: now - 1,
      ArrowRight: now + 1,
      Home: range[0],
      End: range[1],
    };
    const target = stops[event.key];
    if (target !== undefined) {
      setHover(null);
      setPin(sessions[Math.max(range[0], Math.min(range[1], target))]!.t);
    } else if (event.key === "Escape" && [pin, zoom, drag, trendFrom].some((held) => held !== null)) {
      reset();
      setTrendFrom(null);
    } else return;
    event.preventDefault();
  };

  const measured = drag && drag.from !== drag.to ? drag : null;
  const span = measured && {
    from: Math.min(measured.from, measured.to),
    to: Math.max(measured.from, measured.to),
  };

  const priceMove = change(price, readAt);
  const shortMove = change(short, readAt);
  const traded = valueAt(volume, readAt);
  const open = priceMove?.now;
  const announced =
    pin === null
      ? ""
      : [
          `Pinned ${formatReadoutDate(session.t)}`,
          priceMove && `price ${money(priceMove.now.v)}`,
          shortMove && `short interest ${percent(shortMove.now.v)}`,
        ]
          .filter(Boolean)
          .join(", ");

  // The plot takes a tab stop and keys, as the current chart does: it is read with the arrows.
  /* eslint-disable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */
  return (
    <>
      <div className={cx("sh-readout", compact && "sh-readout--stack")}>
        <span className="sh-readout-date">
          {pin !== null ? "Pinned" : at === null ? "Latest" : null}
          <b className="sh-num">{formatReadoutDate(session.t)}</b>
        </span>
        {priceMove && (
          <span className="sh-readout-item">
            <i style={{ background: "var(--chart-2)" }} />
            Price
            <b className="sh-num">{money(priceMove.now.v)}</b>
            <Delta
              value={(priceMove.now.v / priceMove.first.v - 1) * 100}
              unit="%"
              decimals={1}
              of="price"
            />
          </span>
        )}
        {shortMove && (
          <span className="sh-readout-item">
            <i style={{ background: "var(--chart-1)" }} />
            Short
            <b className="sh-num">{percent(shortMove.now.v)}</b>
            <Delta value={shortMove.now.v - shortMove.first.v} />
            {readoutDayKey(shortMove.now.t) !== readoutDayKey(session.t) && (
              <span className="sh-readout-asof">{formatReadoutShortDate(shortMove.now.t)}</span>
            )}
          </span>
        )}
        {traded && price.length > 0 && (
          <span className="sh-readout-item">
            <i className="sh-readout-vol" />
            Vol
            <b className="sh-num">{formatVolume(traded.v)}</b>
          </span>
        )}
        {width >= 760 && open?.open !== undefined && open.high !== undefined && (
          <span className="sh-readout-ohlc sh-num">
            {`O ${fixed(open.open, 2)}  H ${fixed(open.high, 2)}  L ${fixed(open.low, 2)}  C ${fixed(open.v, 2)}`}
          </span>
        )}
        {(zoom !== null || pin !== null) && (
          <button type="button" className="sh-readout-reset" onClick={reset}>
            {zoom ? "Reset zoom" : "Unpin"}
          </button>
        )}
      </div>
      <span className="sh-visually-hidden" role="status">
        {announced}
      </span>
      <div className="sh-chart-plot" data-chart-capture>
        <svg
          ref={svg}
          className="sh-sc-svg"
          width="100%"
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          role="application"
          aria-label={`${label} Arrow keys step through the sessions, Escape releases.`}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={() => setDrag(null)}
          onPointerLeave={() => setHover(null)}
          onDoubleClick={reset}
          onKeyDown={onKeyDown}
        >
          <Regions regions={regions} x={x} from={from} to={to} bottom={bottom} />
          <Markers markers={markers} x={x} from={from} to={to} bottom={bottom} />
          <Drawn view={view} panes={panes} width={width} bottom={bottom} plot={plot} />
          {trendFrom && (
            <circle
              className="sh-sc-drawend"
              cx={x(trendFrom.t)}
              cy={view.scales.find(({ id }) => id === trendFrom.pane)?.y(trendFrom.value)}
              r={4}
            />
          )}
          {span && (
            <rect
              className="sh-sc-measure"
              x={x(span.from)}
              y={TOP}
              width={x(span.to) - x(span.from)}
              height={bottom - TOP}
            />
          )}
          {at !== null && at >= from && at <= to && (
            <Cursor t={at} pinned={pin !== null} view={view} plot={plot} bottom={bottom} />
          )}
          {!compact && (
            <Overview points={sessions} from={from} to={to} top={brushTop} plot={plot} zoomed={zoom !== null} />
          )}
        </svg>
        <PaneNames
          panes={panes}
          right={right}
          indicators={indicators}
          at={readAt}
          price={price}
          short={short}
          onRemove={onRemoveIndicator}
        />
        {span && (
          <MeasureCard
            left={(x(span.from) + x(span.to)) / 2}
            from={span.from}
            to={span.to}
            price={[valueAt(price, span.from), valueAt(price, span.to)]}
            short={[valueAt(short, span.from), valueAt(short, span.to)]}
            sessions={lastAtOrBefore(sessions, span.to) - lastAtOrBefore(sessions, span.from)}
          />
        )}
      </div>
    </>
  );
  /* eslint-enable jsx-a11y/no-noninteractive-tabindex, jsx-a11y/no-noninteractive-element-interactions */
}

// ---------------------------------------------------------------------------
// Layout: everything that changes with the data, the window or the width, and nothing that
// changes with the pointer.
// ---------------------------------------------------------------------------

interface PaneScale {
  id: PaneId;
  top: number;
  height: number;
  y: (value: number) => number;
  value: (py: number) => number;
}

interface PaneArt {
  pane: Pane;
  ticks: { y: number; text: string }[];
  paths: { d: string; className?: string; stroke?: string; fill?: string; dash?: string; width?: number }[];
  bands: {
    x: number;
    y: number;
    width: number;
    height: number;
    color: string;
    /** Left out when no line of the band is free of the levels' names. */
    label?: { text: string; x: number; y: number };
  }[];
  levels: { y: number; labelY: number; x1: number; x2: number; label: string; color?: string; dash?: string }[];
  trends: { x1: number; y1: number; x2: number; y2: number }[];
  notes: { x: number; y: number; text: string; end: boolean }[];
  threshold?: number;
  /** The last value in the window, tagged on the axis. */
  latest?: { x: number; y: number; text: string };
}

function layout({
  panes,
  price,
  short,
  volume,
  indicators,
  levels,
  bands,
  drawings,
  candles,
  from,
  to,
  plot,
  compact,
}: {
  panes: readonly Pane[];
  price: readonly ChartPoint[];
  short: readonly ChartPoint[];
  volume: readonly ChartPoint[];
  indicators: readonly SeriesIndicator[];
  levels: readonly ChartLevel[];
  bands: readonly ChartBand[];
  drawings: readonly Drawing[];
  candles: boolean;
  from: number;
  to: number;
  plot: number;
  compact: boolean;
}) {
  const x = (t: number) => LEFT + ((t - from) / Math.max(1, to - from)) * plot;
  const scales: PaneScale[] = [];
  const art = panes.map((pane): PaneArt => {
    const top = pane.top + (pane.id === "volume" ? 14 : 22);
    const base = pane.top + pane.height - 4;
    const drawn: PaneArt = { pane, ticks: [], paths: [], bands: [], levels: [], trends: [], notes: [] };

    if (pane.id === "volume") {
      const range = indexRange(volume, from, to);
      if (!range) return drawn;
      const cap = volumeCap(values(volume.slice(range[0], range[1] + 1)));
      const bar = Math.max(1, (plot / (range[1] - range[0] + 1)) * 0.66);
      let d = "";
      for (let i = range[0]; i <= range[1]; i++) {
        const { t, v } = volume[i]!;
        const y = base - Math.min(1, v / cap) * (base - top);
        d += `M${(x(t) - bar / 2).toFixed(1)} ${base}V${y.toFixed(1)}h${bar.toFixed(1)}V${base}Z`;
        if (v > cap) {
          const end = x(t) > LEFT + plot / 2;
          drawn.notes.push({ x: x(t) + (end ? -6 : 6), y: top + 8, text: formatVolume(v), end });
        }
      }
      drawn.paths.push({ d, className: "sh-sc-vol" });
      drawn.ticks.push({ y: top, text: formatVolume(cap) });
      return drawn;
    }

    if (pane.id === "panel" && pane.panel) {
      const { panel } = pane;
      const points = panel.seriesId?.endsWith(":short") ? short : price.length ? price : short;
      const range = indexRange(points, from, to);
      if (!range) return drawn;
      const lines = [panel, ...(panel.extraLines ?? [])];
      const [low, high] = panel.domain ??
        extent(lines.map((line) => ({ values: line.values, range }))) ?? [0, 1];
      const y = (v: number) => base - ((v - low) / (high - low || 1)) * (base - top);
      const at = (i: number) => x(points[i]!.t);
      const look = INDICATOR_LOOK[panel.id];
      const colour = look?.colour ?? panel.color;
      for (const level of panel.reference ?? []) {
        if (level >= low && level <= high) {
          drawn.ticks.push({ y: y(level), text: `${level}${panel.unit ?? ""}` });
        }
      }
      if (panel.kind === "area") {
        const floor = Math.max(low, Math.min(high, 0));
        drawn.paths.push({
          d: areaPath(panel.values, floor, range, at, y),
          fill: colour,
          className: "sh-sc-osc-area",
        });
      }
      lines.forEach((line, i) =>
        drawn.paths.push({
          d: linePath(line.values, range, at, y),
          stroke: i ? "var(--chart-8)" : colour,
          dash: i ? "4 3" : undefined,
          width: 1.5,
        }),
      );
      return drawn;
    }

    const id: PaneId = pane.id === "short" ? "short" : "price";
    const points = id === "short" ? short : price;
    const range = indexRange(points, from, to);
    const overlays = indicators.filter(({ seriesId }) => seriesId.endsWith(`:${id}`));
    const at = (i: number) => x(points[i]!.t);
    const mine = drawings.filter((drawing) => drawing.pane === id);
    const paneOf = (axis: "left" | "right"): PaneId => (axis === "left" ? "price" : "short");
    const lines = levels.filter((level) => paneOf(level.axis) === id);
    const ranges = bands.filter((band) => paneOf(band.axis) === id);
    const marks = [
      ...lines.map(({ value }) => value),
      ...ranges.flatMap((band) => [band.low, band.high]),
      ...mine.flatMap((drawing) => (drawing.type === "level" ? [drawing.value] : [])),
    ];
    const reach = range
      ? extent([
          { values: values(points), range },
          ...overlays.flatMap((overlay) =>
            [overlay.values, overlay.upper, overlay.lower].flatMap((list) =>
              list ? [{ values: list, range }] : [],
            ),
          ),
          ...(candles && id === "price"
            ? [
                { values: points.map((p) => p.high), range },
                { values: points.map((p) => p.low), range },
              ]
            : []),
          ...(marks.length ? [{ values: marks, range: [0, marks.length - 1] as const }] : []),
        ])
      : null;
    if (!range || !reach) return drawn;
    const air = (reach[1] - reach[0]) * 0.08 || Math.abs(reach[1]) * 0.08 || 1;
    const low = id === "short" ? Math.max(0, reach[0] - air) : reach[0] - air;
    const high = reach[1] + air;
    const y = (v: number) => base - ((v - low) / (high - low)) * (base - top);
    scales.push({
      id,
      top: pane.top,
      height: pane.height,
      y,
      value: (py) => Math.max(low, Math.min(high, low + ((base - py) / (base - top)) * (high - low))),
    });

    const newest = points[range[1]]!;
    drawn.latest = {
      x: x(newest.t),
      y: y(newest.v),
      text: id === "price" ? newest.v.toFixed(newest.v < 2 ? 3 : 2) : percent(newest.v),
    };
    const ticks = niceTicks(low, high, pane.height > 120 ? 4 : 3);
    const decimals = tickDecimals(ticks);
    for (const tick of ticks) {
      const text = tick.toFixed(decimals);
      drawn.ticks.push({ y: y(tick), text: id === "price" ? `$${text}` : `${text}%` });
    }
    if (id === "short" && low < 10 && high > 10) drawn.threshold = y(10);

    for (const overlay of overlays) {
      const look = INDICATOR_LOOK[overlay.id];
      const colour = look?.colour ?? overlay.color;
      if (overlay.upper && overlay.lower) {
        drawn.paths.push({
          d: areaPath(overlay.upper, overlay.lower, range, at, y),
          fill: colour,
          className: "sh-sc-bandfill",
        });
        for (const edge of [overlay.upper, overlay.lower]) {
          drawn.paths.push({ d: linePath(edge, range, at, y), stroke: colour, dash: "4 3", width: 1 });
        }
      }
      drawn.paths.push({
        d: linePath(overlay.middle ?? overlay.values, range, at, y),
        stroke: colour,
        dash: look?.dash,
        width: 1.5,
      });
    }

    if (id === "price" && candles && range[1] - range[0] > 0) {
      const body = Math.max(1, Math.min(11, (plot / (range[1] - range[0] + 1)) * 0.68));
      const d = { up: "", down: "", upWick: "", downWick: "" };
      for (let i = range[0]; i <= range[1]; i++) {
        const { open, high: top_, low: low_, v: close } = points[i]!;
        if (open === undefined || top_ === undefined || low_ === undefined) continue;
        const px = at(i);
        const from_ = y(Math.max(open, close));
        const size = Math.max(1, y(Math.min(open, close)) - from_);
        const shape = `M${(px - body / 2).toFixed(1)} ${from_.toFixed(1)}h${body.toFixed(1)}v${size.toFixed(1)}h-${body.toFixed(1)}Z`;
        const wick = `M${px.toFixed(1)} ${y(top_).toFixed(1)}V${y(low_).toFixed(1)}`;
        if (close >= open) {
          d.up += shape;
          d.upWick += wick;
        } else {
          d.down += shape;
          d.downWick += wick;
        }
      }
      drawn.paths.push(
        { d: d.upWick, className: "sh-sc-wick sh-sc-wick--up" },
        { d: d.downWick, className: "sh-sc-wick sh-sc-wick--down" },
        { d: d.up, className: "sh-sc-candle sh-sc-candle--up" },
        { d: d.down, className: "sh-sc-candle sh-sc-candle--down" },
      );
    } else {
      const line = values(points);
      drawn.paths.push({
        d: areaPath(line, low, range, at, y),
        fill: `url(#sh-fade-${id})`,
      });
      drawn.paths.push({
        d: linePath(line, range, at, y),
        stroke: id === "short" ? "var(--chart-1)" : "var(--chart-2)",
        width: 2,
      });
    }

    const clamp = (px: number) => Math.max(LEFT, Math.min(LEFT + plot, px));
    for (const band of ranges) {
      const [left, end] = [clamp(x(band.from)), clamp(x(band.to))];
      drawn.bands.push({
        x: left,
        y: y(band.high),
        width: end - left,
        height: y(band.low) - y(band.high),
        color: band.color,
      });
    }
    for (const level of lines) {
      drawn.levels.push({
        y: y(level.value),
        labelY: 0,
        x1: level.from === undefined ? LEFT : clamp(x(level.from)),
        x2: level.to === undefined ? LEFT + plot : clamp(x(level.to)),
        label: level.label,
        color: level.color,
        dash: level.dash ?? "6 4",
      });
    }
    for (const drawing of mine) {
      if (drawing.type === "level") {
        const text = id === "price" ? money(drawing.value) : percent(drawing.value);
        drawn.levels.push({ y: y(drawing.value), labelY: 0, x1: LEFT, x2: LEFT + plot, label: text });
      } else {
        const [a, b] = [drawing.from, drawing.to];
        drawn.trends.push({ x1: x(a.t), y1: y(a.value), x2: x(b.t), y2: y(b.value) });
      }
    }
    // Names of lines that sit close together step apart instead of printing over each other.
    const named = [...drawn.levels].sort((a, b) => a.y - b.y);
    let free = top;
    for (const level of named) {
      level.labelY = Math.max(free, level.y - 5);
      free = level.labelY + LABEL_LINE;
    }
    // A stack that ran out of the pane goes back up, so that it stays off the pane below.
    let lowest = base - 2;
    for (const level of [...named].reverse()) {
      level.labelY = Math.min(level.labelY, lowest);
      lowest = level.labelY - LABEL_LINE;
    }
    const edge = LEFT + plot;
    const taken = named.map(({ label, labelY }) => ({
      left: edge - 6 - textWidth(label),
      right: edge - 6,
      y: labelY,
    }));
    ranges.forEach((band, i) => {
      const box = drawn.bands[i]!;
      if (!band.label) return;
      const left = Math.min(box.x + 6, edge - 6 - textWidth(band.label));
      const place = { left, right: left + textWidth(band.label), y: box.y + 14 };
      const labelY = clearBaseline(place, taken, Math.min(box.y + box.height - 4, base));
      if (labelY !== null) box.label = { text: band.label, x: left, y: labelY };
    });
    return drawn;
  });
  return { x, scales, art, dates: timeTicks(from, to, x, compact ? 48 : 62) };
}

type View = ReturnType<typeof layout>;

const Drawn = memo(function Drawn({
  view,
  panes,
  width,
  bottom,
  plot,
}: {
  view: View;
  panes: readonly Pane[];
  width: number;
  bottom: number;
  plot: number;
}) {
  const edge = LEFT + plot;
  return (
    <g>
      <defs>
        {(["price", "short"] as const).map((id) => (
          <linearGradient key={id} id={`sh-fade-${id}`} x1={0} y1={0} x2={0} y2={1}>
            {[0.18, 0].map((opacity, i) => (
              <stop
                key={opacity}
                offset={`${i * 100}%`}
                stopColor={id === "short" ? "var(--chart-1)" : "var(--chart-2)"}
                stopOpacity={opacity}
              />
            ))}
          </linearGradient>
        ))}
        <clipPath id="sh-sc-clip">
          <rect x={LEFT} y={0} width={plot} height={bottom + 2} />
        </clipPath>
      </defs>
      {view.dates.map(({ t, text }) => (
        <g key={t}>
          <line className="sh-sc-xgrid" x1={view.x(t)} x2={view.x(t)} y1={TOP} y2={bottom} />
          {view.x(t) > LEFT + 14 && view.x(t) < edge - 8 && (
            <text className="sh-chart-tick" x={view.x(t)} y={bottom + 18} textAnchor="middle">
              {text}
            </text>
          )}
        </g>
      ))}
      {panes.slice(1).map((pane) => (
        <line
          key={pane.top}
          className="sh-sc-rule"
          x1={0}
          x2={width}
          y1={pane.top - GAP / 2}
          y2={pane.top - GAP / 2}
        />
      ))}
      {view.art.map(({ pane, ticks, paths, bands, levels, trends, notes, threshold, latest }) => (
        <g key={pane.top}>
          {ticks.map(({ y, text }) => (
            <g key={text}>
              {pane.id !== "volume" && (
                <line
                  className={pane.id === "panel" ? "sh-sc-ref" : "sh-chart-grid"}
                  x1={LEFT}
                  x2={edge}
                  y1={y}
                  y2={y}
                />
              )}
              {/* Its place on the axis goes to the tag when the two would touch. */}
              {!(latest && Math.abs(latest.y - y) < 16) && (
                <text className="sh-chart-tick" x={edge + 8} y={y + 4}>
                  {text}
                </text>
              )}
            </g>
          ))}
          {threshold !== undefined && (
            <g>
              <line className="sh-chart-ref" x1={LEFT} x2={edge} y1={threshold} y2={threshold} />
              <text className="sh-chart-reflabel" x={LEFT + 6} y={threshold - 6}>
                10% short
              </text>
            </g>
          )}
          {bands.map((band) => (
            <g key={`${band.x}:${band.y}`}>
              <rect
                x={band.x}
                y={band.y}
                width={band.width}
                height={band.height}
                fill={band.color}
                opacity={0.12}
              />
              {band.label && (
                <text className="sh-sc-level-label" x={band.label.x} y={band.label.y}>
                  {band.label.text}
                </text>
              )}
            </g>
          ))}
          <g clipPath="url(#sh-sc-clip)">
            {paths.map((path, i) => (
              <path
                key={i}
                d={path.d}
                className={path.className}
                fill={path.className && !path.fill ? undefined : (path.fill ?? "none")}
                stroke={path.stroke}
                strokeWidth={path.width}
                strokeDasharray={path.dash}
                strokeLinejoin="round"
              />
            ))}
            {trends.map((trend, i) => (
              <line key={i} className="sh-sc-draw is-trend" {...trend} />
            ))}
          </g>
          {latest && (
            <g className={`sh-sc-latest sh-sc-latest--${pane.id}`}>
              <circle cx={latest.x} cy={latest.y} r={3} />
              <rect x={edge + 4} y={latest.y - 9} width={width - edge - 4} height={18} rx={4} />
              <text x={(edge + 4 + width) / 2} y={latest.y + 4} textAnchor="middle">
                {latest.text}
              </text>
            </g>
          )}
          {notes.map((note) => (
            <text
              key={note.x}
              className="sh-sc-note"
              x={note.x}
              y={note.y}
              textAnchor={note.end ? "end" : "start"}
            >
              {note.text}
            </text>
          ))}
          {levels.map((level, i) => (
            <g key={i}>
              <line
                className={level.color ? "sh-sc-level" : "sh-sc-draw"}
                style={level.color ? { stroke: level.color } : undefined}
                strokeDasharray={level.dash}
                x1={level.x1}
                x2={level.x2}
                y1={level.y}
                y2={level.y}
              />
              <text className="sh-sc-level-label" x={edge - 6} y={level.labelY} textAnchor="end">
                {level.label}
              </text>
            </g>
          ))}
        </g>
      ))}
    </g>
  );
});

function Regions({
  regions,
  x,
  from,
  to,
  bottom,
}: {
  regions: readonly ChartRegion[];
  x: (t: number) => number;
  from: number;
  to: number;
  bottom: number;
}) {
  return regions.map((region) => {
    const [a, b] = [Math.max(from, region.start), Math.min(to, region.end)];
    if (b <= a) return null;
    return (
      <rect
        key={region.start}
        className={region.tone === "live" ? "sh-sc-region--live" : `sh-sc-div--${region.tone}`}
        x={x(a)}
        y={TOP}
        width={Math.max(2, x(b) - x(a))}
        height={bottom - TOP}
      />
    );
  });
}

function Markers({
  markers,
  x,
  from,
  to,
  bottom,
}: {
  markers: readonly ChartMarker[];
  x: (t: number) => number;
  from: number;
  to: number;
  bottom: number;
}) {
  return markers.map((marker) => {
    if (marker.t < from || marker.t > to) return null;
    const px = x(marker.t);
    const late = marker.t > (from + to) / 2;
    return (
      <g key={marker.t}>
        <line
          className="sh-sc-event"
          style={{ stroke: marker.color }}
          x1={px}
          x2={px}
          y1={TOP}
          y2={bottom}
        />
        <text
          className="sh-sc-event-label"
          x={px + (late ? -6 : 6)}
          y={TOP + 10}
          textAnchor={late ? "end" : "start"}
        >
          {marker.label}
        </text>
      </g>
    );
  });
}

function Cursor({
  t,
  pinned,
  view,
  plot,
  bottom,
}: {
  t: number;
  pinned: boolean;
  view: View;
  plot: number;
  bottom: number;
}) {
  const px = view.x(t);
  const tag = Math.max(LEFT + 44, Math.min(LEFT + plot - 44, px));
  return (
    <g pointerEvents="none">
      <line className={cx("sh-chart-cursor", pinned && "is-pinned")} x1={px} x2={px} y1={TOP} y2={bottom} />
      <g className="sh-sc-curdate" transform={`translate(${tag},${bottom + 14})`}>
        <rect x={-44} y={-12} width={88} height={18} rx={4} />
        <text y={1} textAnchor="middle">
          {formatReadoutDate(t)}
        </text>
      </g>
    </g>
  );
}

/** The whole period with the part on screen marked. A press moves a zoomed window there. */
const Overview = memo(function Overview({
  points,
  from,
  to,
  top,
  plot,
  zoomed,
}: {
  points: readonly ChartPoint[];
  from: number;
  to: number;
  top: number;
  plot: number;
  zoomed: boolean;
}) {
  const first = points[0];
  const last = points.at(-1);
  const area = useMemo(() => {
    const range: [number, number] = [0, points.length - 1];
    const reach = extent([{ values: values(points), range }]);
    if (!first || !last || !reach) return "";
    const x = (i: number) => LEFT + ((points[i]!.t - first.t) / Math.max(1, last.t - first.t)) * plot;
    const y = (v: number) =>
      top + BRUSH - 2 - ((v - reach[0]) / (reach[1] - reach[0] || 1)) * (BRUSH - 6);
    return areaPath(values(points), reach[0], range, x, y);
  }, [points, first, last, plot, top]);
  if (!first || !last) return null;
  const x = (t: number) =>
    LEFT + Math.max(0, Math.min(1, (t - first.t) / Math.max(1, last.t - first.t))) * plot;
  return (
    <g style={{ cursor: zoomed ? "grab" : "default" }}>
      <rect className="sh-sc-brush-bg" x={LEFT} y={top} width={plot} height={BRUSH} rx={4} />
      <path className="sh-sc-brush-area" d={area} />
      <rect
        className="sh-sc-brush-win"
        x={x(from)}
        y={top}
        width={Math.max(4, x(to) - x(from))}
        height={BRUSH}
        rx={4}
      />
      {[first, last].map(({ t }, i) => (
        <text
          key={t}
          className="sh-sc-brush-date"
          x={x(t) + (i ? -6 : 6)}
          y={top + 12}
          textAnchor={i ? "end" : "start"}
        >
          {formatReadoutDate(t).split(" ").slice(1).join(" ")}
        </text>
      ))}
    </g>
  );
});

/** What each pane holds, and the figure at the crosshair, in its top left corner. */
function PaneNames({
  panes,
  right,
  indicators,
  at,
  price,
  short,
  onRemove,
}: {
  panes: readonly Pane[];
  right: number;
  indicators: readonly SeriesIndicator[];
  at: number;
  price: readonly ChartPoint[];
  short: readonly ChartPoint[];
  onRemove?: (id: string) => void;
}) {
  return panes.map((pane) => {
    const names =
      pane.id === "panel"
        ? pane.panel
          ? [pane.panel]
          : []
        : indicators.filter(({ seriesId }) => seriesId.endsWith(`:${pane.id}`));
    const onShorts =
      pane.id === "short" || (pane.panel?.seriesId?.endsWith(":short") ?? false) || !price.length;
    const points = onShorts ? short : price;
    const index = lastAtOrBefore(points, at);
    const title = { price: "Price", volume: "Volume", short: "Short interest", panel: null }[pane.id];
    return (
      <div
        key={pane.top}
        className="sh-sc-chips"
        style={{ top: pane.top, left: LEFT + 2, right }}
      >
        {title && <span className="sh-sc-chip is-caption">{title}</span>}
        {names.map((item) => {
          const look = INDICATOR_LOOK[item.id];
          const value = item.values[index];
          return (
            <span key={item.id} className="sh-sc-chip">
              <svg className="sh-swatch" width={22} height={8} viewBox="0 0 22 8" aria-hidden>
                <line
                  x1={1}
                  x2={21}
                  y1={4}
                  y2={4}
                  stroke={look?.colour ?? item.color}
                  strokeWidth={2}
                  strokeDasharray={look?.dash}
                  strokeLinecap="round"
                />
              </svg>
              {"caption" in item && item.caption ? item.caption : item.label}
              {value != null && <b className="sh-num">{value.toFixed(2)}</b>}
              {onRemove && (
                <button
                  type="button"
                  className="sh-sc-chip-x"
                  aria-label={`Remove ${item.label}`}
                  onClick={() => onRemove(item.id)}
                >
                  <Icon name="close" size={12} />
                </button>
              )}
            </span>
          );
        })}
      </div>
    );
  });
}

function MeasureCard({
  left,
  from,
  to,
  price: [priceFrom, priceTo],
  short: [shortFrom, shortTo],
  sessions,
}: {
  left: number;
  from: number;
  to: number;
  price: (ChartPoint | undefined)[];
  short: (ChartPoint | undefined)[];
  sessions: number;
}) {
  const move = priceFrom && priceTo ? (priceTo.v / priceFrom.v - 1) * 100 : null;
  return (
    <div className="sh-sc-measbox" style={{ left, top: TOP + 24 }}>
      {move !== null && <b className={cx("sh-num", move >= 0 ? "sh-up" : "sh-down")}>{signed(move, 1)}%</b>}
      {shortFrom && shortTo && (
        <span className="sh-num">Short {signed(shortTo.v - shortFrom.v, 2)} pp</span>
      )}
      <span>
        {sessions} {sessions === 1 ? "session" : "sessions"}, {formatReadoutShortDate(from)} to{" "}
        {formatReadoutShortDate(to)}
      </span>
    </div>
  );
}
