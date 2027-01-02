"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import type { Vec } from "~/@/lib/uplift/globe-pack";
import {
  CHANGE_STEPS,
  LEVEL_STEPS,
  buildGlobe,
  drawGlobe,
  fillOf,
  findOnGlobe,
  type GlobeColour,
  type GlobeLook,
  type GlobeRegion,
  type GlobeTag,
  type GlobeTile,
  type GlobeView,
} from "~/@/lib/uplift/globe-view";
import { companiesOf, type IndustryGlobeData } from "~/@/lib/uplift/industry-globe";
import { cx, shortDate, signed } from "../format";
import { ButtonLink, ChartCard, Icon } from "../primitives";
import { RangePicker } from "../range-picker";

const COLOURS = [
  { value: "change", label: "Change" },
  { value: "level", label: "Level" },
] as const;
const ORDERS = {
  pct: { label: "Most shorted", sort: (a: GlobeTile, b: GlobeTile) => b.pct - a.pct },
  rose: { label: "Rose most", sort: (a: GlobeTile, b: GlobeTile) => (b.change ?? -999) - (a.change ?? -999) },
  fell: { label: "Fell most", sort: (a: GlobeTile, b: GlobeTile) => (a.change ?? 999) - (b.change ?? 999) },
  cap: { label: "Largest", sort: (a: GlobeTile, b: GlobeTile) => (b.cap ?? 0) - (a.cap ?? 0) },
} as const;
type Order = keyof typeof ORDERS;

interface Facing {
  yaw: number;
  pitch: number;
  zoom: number;
}
const CLOSEST = 7;
const STEEPEST = 1.35;
/** Rows at first, about as tall as the globe beside them, and added each time. All would be 800 buttons. */
const ROWS = 10;
const MORE = 20;

const level = (value: number) => Math.max(-STEEPEST, Math.min(STEEPEST, value));
const inZoom = (value: number) => Math.max(1, Math.min(CLOSEST, value));
const towards = ([x, y, z]: Vec) => ({ yaw: Math.atan2(x, z), pitch: level(Math.asin(y)) });
const money = (cap: number | null) =>
  cap === null ? "no price held" : cap >= 1000 ? `$${(cap / 1000).toFixed(1)}B` : cap >= 1 ? `$${Math.round(cap)}M` : "under $1M";
const points = (change: number) => (Math.abs(change) < 0.005 ? "no change" : `${signed(change, 2)} pp`);

/** The stylesheet's colours for the globe, as the page shows them now. */
function readLook(element: HTMLElement, dark: boolean): GlobeLook {
  const style = getComputedStyle(element);
  const read = (name: string) => style.getPropertyValue(`--globe-${name}`).trim() || "#888888";
  return {
    ground: read("ground"),
    ring: read("ring"),
    flat: read("flat"),
    none: read("none"),
    dim: read("dim"),
    rose: [read("rose-1"), read("rose-2"), read("rose-3")],
    fell: [read("fell-1"), read("fell-2"), read("fell-3")],
    level: [read("level-0"), read("level-1"), read("level-2"), read("level-3"), read("level-4")],
    hue: [read("edge-0"), read("edge-1"), read("edge-2"), read("edge-3")],
    font: style.fontFamily || "sans-serif",
    dark,
  };
}

/**
 * Every company with a reported short position on one globe, packed edge to edge: the companies
 * of an industry together, a bigger company a bigger cell, red where short selling rose and
 * green where it fell. The list beside it holds the same figures.
 */
export function IndustryGlobe({ data }: { data: IndustryGlobeData }) {
  const globe = useMemo(() => buildGlobe(data.industries, companiesOf(data)), [data]);
  const ranks = useMemo(
    () => new Map([...globe.tiles].sort(ORDERS.pct.sort).map((tile, index) => [tile, index + 1])),
    [globe],
  );
  const regions = useMemo(() => [...globe.regions].sort((a, b) => b.own.length - a.own.length), [globe]);
  const [by, setBy] = useState<GlobeColour>("change");
  const [region, setRegion] = useState<GlobeRegion | null>(null);
  const [picked, setPicked] = useState<GlobeTile | null>(null);
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState<Order>("pct");
  const [rows, setRows] = useState(ROWS);
  const [tip, setTip] = useState<{ tile?: GlobeTile; region?: GlobeRegion; x: number; y: number } | null>(null);
  const [hidden, setHidden] = useState<GlobeRegion[]>([]);
  const [look, setLook] = useState<GlobeLook | null>(null);

  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const words = query.trim().toLowerCase();
  const matches = useCallback(
    (tile: GlobeTile) =>
      (!region || tile.industry === region.index) &&
      (!words || `${tile.code} ${tile.name}`.toLowerCase().includes(words)),
    [region, words],
  );
  const listed = useMemo(() => globe.tiles.filter(matches).sort(ORDERS[order].sort), [globe, matches, order]);

  // A last few are shown with the rest: no one presses "Show more" for one company.
  const drawn = listed.length <= rows + 4 ? listed : listed.slice(0, rows);

  const start = towards(regions[0]?.middle ?? [0, 0, 1]);
  // What moves lives outside React: a turn is a new frame, not a new render.
  const motion = useRef({
    // The largest industry, a little to one side so that its neighbours show too.
    view: { yaw: start.yaw + 0.7, pitch: start.pitch * 0.5, zoom: 1 } as Facing,
    size: { width: 0, height: 0, scale: 1 },
    drawn: { yaw: 0, pitch: 0, radius: 1, x: 0, y: 0 } as GlobeView,
    tags: [] as GlobeTag[],
    fly: null as { from: Facing; to: Facing; at: number } | null,
    spin: [0, 0] as [number, number],
    held: new Map<number, { x: number; y: number; at: number }>(),
    moved: 0,
    pinch: 0,
    frame: 0,
    last: 0,
  });
  const scene = useRef({ by, region, picked, look, matches, over: null as GlobeTile | null });
  scene.current = { ...scene.current, by, region, picked, look, matches };

  const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const base = () => (Math.min(motion.current.size.width, motion.current.size.height) / 2) * 0.97;

  /** Draws a frame, and asks for another only while something still moves. */
  const tick = useCallback(
    (now: number) => {
      const m = motion.current;
      m.frame = 0;
      const ctx = canvas.current?.getContext("2d");
      const { look: colours, ...state } = scene.current;
      if (!ctx || !colours || m.size.width === 0) return;
      const passed = Math.max(0, Math.min(50, now - m.last)) / 1000;
      m.last = now;
      if (m.fly) {
        const along = Math.min(1, (now - m.fly.at) / 850);
        const eased = 1 - (1 - along) ** 3;
        for (const key of ["yaw", "pitch", "zoom"] as const)
          m.view[key] = m.fly.from[key] + (m.fly.to[key] - m.fly.from[key]) * eased;
        if (along === 1) m.fly = null;
      } else if (m.held.size === 0) {
        m.view.yaw += m.spin[0] * passed;
        m.view.pitch = level(m.view.pitch + m.spin[1] * passed);
        const slower = Math.exp(-3.2 * passed);
        m.spin = [m.spin[0] * slower, m.spin[1] * slower];
        if (Math.abs(m.spin[0]) + Math.abs(m.spin[1]) < 0.02) m.spin = [0, 0];
      }
      const { width, height, scale } = m.size;
      m.drawn = {
        yaw: m.view.yaw,
        pitch: m.view.pitch,
        radius: base() * m.view.zoom * scale,
        x: (width / 2) * scale,
        y: (height / 2) * scale,
      };
      ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
      m.tags = drawGlobe(ctx, globe, m.drawn, {
        look: colours,
        by: state.by,
        lit: state.matches,
        region: state.region,
        picked: state.picked,
        over: state.over,
        scale,
      });
      if (m.fly !== null || m.spin[0] !== 0 || m.spin[1] !== 0) {
        m.frame = requestAnimationFrame(tick);
        return;
      }
      if (m.held.size > 0) return;
      const { yaw, pitch } = m.view;
      const facing = ([x, y, z]: Vec) =>
        x * Math.sin(yaw) * Math.cos(pitch) + y * Math.sin(pitch) + z * Math.cos(yaw) * Math.cos(pitch);
      const away = globe.regions.filter(({ middle }) => facing(middle) < 0.12);
      setHidden((was) => (was.length === away.length && was.every((item, i) => item === away[i]) ? was : away));
    },
    [globe],
  );
  const redraw = useCallback(() => {
    const m = motion.current;
    if (m.frame !== 0) return;
    m.last = performance.now();
    m.frame = requestAnimationFrame(tick);
  }, [tick]);

  const flyTo = useCallback(
    (to: Partial<Facing>) => {
      const m = motion.current;
      const from = { ...m.view };
      const end = { ...from, ...to };
      // The short way round.
      end.yaw = from.yaw + Math.atan2(Math.sin(end.yaw - from.yaw), Math.cos(end.yaw - from.yaw));
      m.spin = [0, 0];
      if (calm()) {
        m.view = end;
        m.fly = null;
      } else m.fly = { from, to: end, at: performance.now() };
      redraw();
    },
    [redraw],
  );

  // The page's class and not useTheme: that says "dark" before the page has the dark colours to read.
  useEffect(() => {
    const page = document.documentElement;
    const read = () => {
      if (stage.current) setLook(readLook(stage.current, page.classList.contains("dark")));
    };
    read();
    const turned = new MutationObserver(read);
    turned.observe(page, { attributes: true, attributeFilter: ["class"] });
    return () => turned.disconnect();
  }, []);
  useEffect(redraw, [redraw, by, region, picked, look, matches]);
  useEffect(() => {
    const box = stage.current;
    if (!box) return;
    const fit = () => {
      const { width, height } = box.getBoundingClientRect();
      const scale = Math.min(2, window.devicePixelRatio || 1);
      motion.current.size = { width, height, scale };
      if (canvas.current) {
        canvas.current.width = Math.round(width * scale);
        canvas.current.height = Math.round(height * scale);
      }
      redraw();
    };
    fit();
    const watch = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fit);
    watch?.observe(box);
    void document.fonts?.ready.then(redraw);
    const m = motion.current;
    return () => {
      watch?.disconnect();
      cancelAnimationFrame(m.frame);
      m.frame = 0;
    };
  }, [redraw]);

  const chooseRegion = (next: GlobeRegion | null) => {
    setRegion(next);
    setPicked(null);
    setRows(ROWS);
    flyTo(
      next ? { ...towards(next.middle), zoom: inZoom(0.8 / Math.sin(Math.min(1.2, next.reach))) } : { zoom: 1 },
    );
  };
  const choose = (tile: GlobeTile) => {
    if (tile === picked) {
      setPicked(null);
      return;
    }
    setPicked(tile);
    flyTo({
      ...towards(tile.middle),
      zoom: Math.max(motion.current.view.zoom, inZoom(Math.min(5, 24 / (tile.room * base())))),
    });
  };
  const clear = () => {
    setRegion(null);
    setPicked(null);
    setQuery("");
    setRows(ROWS);
    flyTo({ zoom: 1 });
  };
  const zoomBy = (times: number) => {
    const { fly, view } = motion.current;
    flyTo({ zoom: inZoom((fly?.to.zoom ?? view.zoom) * times) });
  };

  const find = (event: PointerEvent, slack = 0) => {
    const box = canvas.current!.getBoundingClientRect();
    const { scale } = motion.current.size;
    const { tags, drawn } = motion.current;
    return findOnGlobe(
      globe,
      tags,
      drawn,
      (event.clientX - box.left) * scale,
      (event.clientY - box.top) * scale,
      slack * scale,
    );
  };
  const point = (event: PointerEvent | null) => {
    const under = event && find(event);
    const over = under && "tile" in under ? under.tile : null;
    if (over !== scene.current.over) {
      scene.current.over = over;
      redraw();
    }
    if (!event || !under) {
      setTip(null);
      return;
    }
    const box = stage.current!.getBoundingClientRect();
    setTip({ ...under, x: event.clientX - box.left, y: event.clientY - box.top });
  };
  const onDown = (event: PointerEvent<HTMLDivElement>) => {
    const m = motion.current;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    m.held.set(event.pointerId, { x: event.clientX, y: event.clientY, at: event.timeStamp });
    m.moved = m.held.size === 1 ? 0 : 99;
    m.pinch = 0;
    m.fly = null;
    m.spin = [0, 0];
  };
  const onMove = (event: PointerEvent<HTMLDivElement>) => {
    const m = motion.current;
    const was = m.held.get(event.pointerId);
    if (!was) {
      if (event.pointerType === "mouse") point(event);
      return;
    }
    const [dx, dy] = [event.clientX - was.x, event.clientY - was.y];
    const passed = Math.max(8, event.timeStamp - was.at) / 1000;
    m.held.set(event.pointerId, { x: event.clientX, y: event.clientY, at: event.timeStamp });
    if (m.held.size === 2) {
      const [a, b] = [...m.held.values()] as [typeof was, typeof was];
      const apart = Math.hypot(a.x - b.x, a.y - b.y);
      if (m.pinch > 0) m.view.zoom = inZoom((m.view.zoom * apart) / m.pinch);
      m.pinch = apart;
      redraw();
      return;
    }
    m.moved += Math.abs(dx) + Math.abs(dy);
    if (m.moved < 8) return;
    point(null);
    const radius = base() * m.view.zoom;
    m.view.yaw -= dx / radius;
    m.view.pitch = level(m.view.pitch + dy / radius);
    m.spin = [(-dx / radius / passed) * 0.5 + m.spin[0] * 0.5, (dy / radius / passed) * 0.5 + m.spin[1] * 0.5];
    redraw();
  };
  const onUp = (event: PointerEvent<HTMLDivElement>) => {
    const m = motion.current;
    const was = m.held.get(event.pointerId);
    if (!was) return;
    m.held.delete(event.pointerId);
    m.pinch = 0;
    if (event.timeStamp - was.at > 80 || calm()) m.spin = [0, 0];
    redraw();
    if (event.type !== "pointerup" || m.moved >= 8) return;
    const under = find(event, event.pointerType === "mouse" ? 0 : 5);
    point(null);
    if (!under) clear();
    else if ("tile" in under) choose(under.tile);
    else chooseRegion(under.region === region ? null : under.region);
  };
  const onKey = (event: KeyboardEvent) => {
    const turns: Record<string, [number, number]> = {
      ArrowLeft: [-0.3, 0],
      ArrowRight: [0.3, 0],
      ArrowUp: [0, 0.25],
      ArrowDown: [0, -0.25],
    };
    const turn = turns[event.key];
    if (turn) {
      const { fly, view } = motion.current;
      const { yaw, pitch } = fly?.to ?? view;
      flyTo({ yaw: yaw + turn[0], pitch: level(pitch + turn[1]) });
    } else if (event.key === "+" || event.key === "=") zoomBy(1.4);
    else if (event.key === "-") zoomBy(1 / 1.4);
    else if (event.key === "Escape") clear();
    else return;
    event.preventDefault();
  };

  const keyOf = by === "change" ? ["fell-3", "fell-2", "fell-1", "flat", "rose-1", "rose-2", "rose-3"] : ["level-0", "level-1", "level-2", "level-3", "level-4"];
  const said = (tile: GlobeTile) =>
    `${tile.pct.toFixed(2)}% short, ${tile.change === null ? "no comparable change" : points(tile.change)}`;

  return (
    <ChartCard
      id="industry-globe"
      title="Every shorted company, by industry"
      sub={`${globe.tiles.length} companies in ${globe.regions.length} industries. A bigger company has a bigger cell.`}
      tools={
        <div className="sh-globe-by">
          <RangePicker label="Colour by" options={COLOURS} value={by} onChange={setBy} />
        </div>
      }
      foot={`Source: ASIC short position report for ${shortDate(data.asOf, true)}${data.since ? `, against ${shortDate(data.since, true)}` : ""}. Market cap is the last close times the shares on issue in ASIC’s report.`}
    >
      {/* A phone has no room for 25 names: there they are a menu. */}
      <label className="sh-globe-menu">
        Industry
        <select
          className="sh-input"
          value={region?.slug ?? ""}
          onChange={(event) => chooseRegion(regions.find(({ slug }) => slug === event.target.value) ?? null)}
        >
          <option value="">All industries ({globe.tiles.length})</option>
          {regions.map((item) => (
            <option key={item.slug} value={item.slug}>
              {item.short} ({item.own.length})
            </option>
          ))}
        </select>
      </label>
      <ul className="sh-globe-pills" aria-label="Industries">
        <li>
          <button type="button" aria-pressed={!region} onClick={() => chooseRegion(null)}>
            All <span>{globe.tiles.length}</span>
          </button>
        </li>
        {regions.map((item) => (
          <li key={item.slug}>
            <button
              type="button"
              aria-pressed={item === region}
              title={item.name}
              onClick={() => chooseRegion(item === region ? null : item)}
            >
              <i data-edge={item.hue} aria-hidden />
              {item.short} <span>{item.own.length}</span>
            </button>
          </li>
        ))}
      </ul>

      <div className="sh-globe">
        <div>
          <div ref={stage} className="sh-globe-stage">
            <canvas ref={canvas} aria-hidden />
            {/* An application: it has keys of its own, which its name tells a screen reader. */}
            {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
            <div
              className="sh-globe-ball"
              data-close={(region ?? picked) ? "" : undefined}
              role="application"
              // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
              tabIndex={0}
              aria-label="Globe of companies. Arrow keys turn it, plus and minus zoom, Escape clears. The list has the same figures."
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
              onPointerLeave={() => point(null)}
              onKeyDown={onKey}
            />
            {tip && (
              <div
                className="sh-globe-tip"
                style={{
                  left: tip.x,
                  top: tip.y,
                  transform: `translate(${tip.x > motion.current.size.width / 2 ? "calc(-100% - 14px)" : "14px"}, ${tip.y > motion.current.size.height / 2 ? "calc(-100% - 10px)" : "14px"})`,
                }}
              >
                <b>{tip.tile?.name ?? tip.region?.name}</b>
                {tip.tile ? (
                  <>
                    {said(tip.tile)}
                    <br />
                    {money(tip.tile.cap)}
                  </>
                ) : (
                  `${tip.region!.own.length} ${tip.region!.own.length === 1 ? "company" : "companies"}`
                )}
              </div>
            )}
          </div>
          <div className="sh-globe-under">
            <p>
              {picked ? (
                <>
                  <b>{picked.name}</b>
                  {said(picked)}
                </>
              ) : region ? (
                <>
                  <b>{region.name}</b>
                  {region.own.length} {region.own.length === 1 ? "company" : "companies"}
                </>
              ) : (
                "Drag to turn, press a company or an industry"
              )}
            </p>
            <div>
              <button type="button" aria-label="Zoom in" onClick={() => zoomBy(1.5)}>
                <Icon name="plus" size={18} />
              </button>
              <button type="button" aria-label="Zoom out" onClick={() => zoomBy(1 / 1.5)}>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                  <path d="M5 12h14" />
                </svg>
              </button>
              <button
                type="button"
                className="is-wide"
                onClick={() => flyTo({ yaw: motion.current.view.yaw + Math.PI * 0.999 })}
              >
                Far side
              </button>
            </div>
          </div>
          {hidden.length > 0 && (
            <p className="sh-globe-far">
              <span className="is-brief">
                {hidden.length} of {regions.length} industries are on the far side.
              </span>
              <span className="is-full">
                On the far side:{" "}
                {hidden.map((item) => (
                  <button key={item.slug} type="button" onClick={() => chooseRegion(item)}>
                    {item.short}
                  </button>
                ))}
              </span>
            </p>
          )}
          <p className="sh-globe-key">
            <span>
              <b>{by === "change" ? "Less shorted" : `Under ${LEVEL_STEPS[0]}%`}</b>
              <span aria-hidden>
                {keyOf.map((tone) => (
                  <i key={tone} data-tone={tone} />
                ))}
              </span>
              {by === "change" ? "More" : `${LEVEL_STEPS.at(-1)}% or more`}
            </span>
            <span className="sh-num">
              {by === "change" ? `±${CHANGE_STEPS.join(" / ±")} pp` : LEVEL_STEPS.map((step) => `${step}%`).join(" / ")}
            </span>
            {by === "change" && (
              <span>
                <span aria-hidden>
                  <i data-tone="none" />
                </span>
                No comparable change
              </span>
            )}
            <span className="sh-globe-says">
              Four times the market cap is twice the area. The edge colours tell one industry from the next: two that
              touch never share one.
            </span>
          </p>
        </div>

        <div className="sh-globe-side">
          {picked && (
            <div className="sh-globe-card" aria-live="polite">
              <h3>{picked.name}</h3>
              <p>
                {picked.code}, {data.industries[picked.industry]!.name}
              </p>
              <p className="sh-globe-figure">{picked.pct.toFixed(2)}%</p>
              <dl>
                <div>
                  <dt>{data.since ? `Since ${shortDate(data.since)}` : "Change"}</dt>
                  <dd className={cx(picked.change !== null && Math.abs(picked.change) >= 0.005 && (picked.change > 0 ? "is-up" : "is-down"))}>
                    {picked.change === null ? "Not comparable" : points(picked.change)}
                  </dd>
                </div>
                <div>
                  <dt>Market cap</dt>
                  <dd>{money(picked.cap)}</dd>
                </div>
                <div>
                  <dt>Most shorted</dt>
                  <dd>
                    {ranks.get(picked)} of {globe.tiles.length}
                  </dd>
                </div>
              </dl>
              <p className="sh-actions">
                <ButtonLink href={`/shorts/${picked.code}`} variant="primary" iconRight="arrow-right" prefetch={false}>
                  Open {picked.code}
                </ButtonLink>
                <ButtonLink href={`/industry/${data.industries[picked.industry]!.slug}`} prefetch={false}>
                  {data.industries[picked.industry]!.short}
                </ButtonLink>
              </p>
            </div>
          )}
          <div className="sh-globe-find">
            <input
              className="sh-input"
              type="search"
              value={query}
              placeholder="Find a company"
              aria-label="Find a company by name or code"
              autoComplete="off"
              onChange={(event) => {
                setQuery(event.target.value);
                setRows(ROWS);
              }}
            />
            <select className="sh-input" aria-label="Order" value={order} onChange={(event) => setOrder(event.target.value as Order)}>
              {Object.entries(ORDERS).map(([value, { label }]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <p className="sh-globe-count" role="status">
            {region ? `${region.short}: ` : ""}
            {listed.length} {listed.length === 1 ? "company" : "companies"}
          </p>
          <ul className="sh-globe-list">
            {drawn.map((tile) => (
              <li key={tile.code}>
                <button type="button" aria-pressed={tile === picked} onClick={() => choose(tile)}>
                  <i style={look ? { background: fillOf(tile, by, look) } : undefined} aria-hidden />
                  <span>
                    <b>{tile.name}</b>
                    {tile.code}, {money(tile.cap)}
                  </span>
                  <span className="sh-num">{tile.pct.toFixed(2)}%</span>
                  <span className="sh-num" title={tile.change === null ? "The two reports cannot be compared" : undefined}>
                    {tile.change === null ? "–" : signed(tile.change, 2)}
                  </span>
                </button>
              </li>
            ))}
            {listed.length === 0 && <li className="is-none">No company here matches that.</li>}
            {listed.length > drawn.length && (
              <li>
                <button type="button" className="is-more" onClick={() => setRows(rows + MORE)}>
                  Show more
                </button>
              </li>
            )}
          </ul>
        </div>
      </div>
    </ChartCard>
  );
}
