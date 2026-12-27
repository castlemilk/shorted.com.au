"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { chartPointer } from "../page/chart-pointer";
import { fixed, shortDate } from "../format";

interface Day {
  date: string;
  close: number;
  volume: number;
}
interface Report {
  date: string;
  pct: number;
}
interface PanelData {
  days: Day[];
  reports: Report[];
}

const PRICE = { top: 8, height: 150 };
const VOLUME = { top: 170, height: 36 };
const SHORT = { top: 236, height: 110 };
const HEIGHT = 372;
const RIGHT = 52;
const FALLBACK_WIDTH = 640;

/**
 * A stock's price, volume and short interest over three months, stacked on one time axis:
 * never two scales on one pane. It fetches when it comes near the screen, by the calls the
 * stock page's chart makes. The full chart, with its ranges and indicators, is a click away.
 */
export function PriceShortPanel({ code, name }: { code: string; name: string }) {
  const frame = useRef<HTMLDivElement>(null);
  const [data, setData] = useState<PanelData | "failed" | null>(null);
  const [width, setWidth] = useState(FALLBACK_WIDTH);

  useEffect(() => {
    const element = frame.current;
    if (!element) return;
    let gone = false;
    const resize = new ResizeObserver(() => setWidth(element.clientWidth || FALLBACK_WIDTH));
    resize.observe(element);
    const near = new IntersectionObserver(
      (entries) => {
        if (!entries.some(({ isIntersecting }) => isIntersecting)) return;
        near.disconnect();
        void import("./load-panel")
          .then(({ loadPanel }) => loadPanel(code))
          .then((loaded) => !gone && setData(loaded ?? "failed"))
          .catch(() => !gone && setData("failed"));
      },
      { rootMargin: "400px" },
    );
    near.observe(element);
    return () => {
      gone = true;
      resize.disconnect();
      near.disconnect();
    };
  }, [code]);

  return (
    <div ref={frame} className="sh-panel" style={{ minHeight: HEIGHT + 28 }}>
      {data === null ? (
        <span className="sh-pending" style={{ display: "block", width: "100%", height: HEIGHT }} />
      ) : data === "failed" ? (
        <p className="sh-muted">The chart for {name} did not load. The stock page has it.</p>
      ) : (
        <Panes data={data} width={width} code={code} name={name} />
      )}
    </div>
  );
}

function ticks(low: number, high: number, count: number): number[] {
  const rough = (high - low || 1) / count;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * size).find((n) => n >= rough) ?? rough;
  const out: number[] = [];
  for (let v = Math.ceil(low / step) * step; v <= high + step * 1e-6; v += step) {
    out.push(Number(v.toFixed(6)));
  }
  return out;
}

function Panes({
  data: { days, reports },
  width,
  code,
  name,
}: {
  data: PanelData;
  width: number;
  code: string;
  name: string;
}) {
  const [at, setAt] = useState<number | null>(null);
  const title = useId();
  const plot = width - RIGHT;

  const view = useMemo(() => {
    const start = Date.parse([days[0]?.date, reports[0]?.date].filter(Boolean).sort()[0]!);
    const end = Date.parse([days.at(-1)?.date, reports.at(-1)?.date].filter(Boolean).sort().at(-1)!);
    const x = (date: string) =>
      Number((4 + ((Date.parse(date) - start) / Math.max(end - start, 1)) * (plot - 8)).toFixed(1));
    const scale = (values: number[], pane: typeof PRICE, fromZero = false) => {
      const lowest = fromZero ? 0 : Math.min(...values);
      const highest = Math.max(...values);
      const air = fromZero ? 0 : (highest - lowest || highest || 1) * 0.08;
      const [low, high] = [lowest - air, highest + (air || highest * 0.08 || 1)];
      return {
        y: (v: number) =>
          Number((pane.top + pane.height * (1 - (v - low) / (high - low))).toFixed(1)),
        ticks: ticks(low, high, 3),
      };
    };
    const line = (points: [number, number][]) =>
      points.map(([px, py], i) => `${i ? "L" : "M"}${px} ${py}`).join("");
    const price = scale(days.map(({ close }) => close), PRICE);
    const volume = scale(days.map((d) => d.volume), VOLUME, true);
    const short = scale(reports.map(({ pct }) => pct), SHORT, true);
    const months = [...new Set(days.map(({ date }) => date.slice(0, 7)))].slice(1);
    return {
      x,
      price,
      volume,
      short,
      priceLine: line(days.map(({ date, close }) => [x(date), price.y(close)])),
      shortLine: line(reports.map(({ date, pct }) => [x(date), short.y(pct)])),
      months: months.map((month) => {
        const first = days.find(({ date }) => date.startsWith(month))!;
        return { x: x(first.date), label: shortDate(first.date).split(" ")[1] };
      }),
    };
  }, [days, reports, plot]);

  const day = at === null ? days.at(-1)! : (days[at] ?? days.at(-1)!);
  const report = reports.filter(({ date }) => date <= day.date).at(-1) ?? reports[0]!;
  const decimals = day.close < 2 ? 3 : 2;
  const base = SHORT.top + SHORT.height;

  return (
    <>
      <p className="sh-panel-read sh-mono" aria-live="off">
        <span>{shortDate(day.date, true)}</span>
        <span>
          Close <b>${fixed(day.close, decimals)}</b>
        </span>
        <span>
          Short{" "}
          <b>
            {fixed(report.pct, 2)}%
          </b>
          {report.date !== day.date && ` (${shortDate(report.date)})`}
        </span>
      </p>
      <svg
        className="sh-panel-svg"
        width={width}
        height={HEIGHT}
        viewBox={`0 0 ${width} ${HEIGHT}`}
        role="img"
        aria-labelledby={title}
        {...chartPointer(
          (clientX, box) => {
            const px = clientX - box.left;
            let nearest = 0;
            days.forEach(({ date }, i) => {
              if (Math.abs(view.x(date) - px) < Math.abs(view.x(days[nearest]!.date) - px)) nearest = i;
            });
            setAt(nearest);
          },
          () => setAt(null),
        )}
      >
        <title id={title}>
          {`${name} (${code}) from ${shortDate(days[0]!.date, true)} to ${shortDate(days.at(-1)!.date, true)}: close from $${fixed(days[0]!.close, decimals)} to $${fixed(days.at(-1)!.close, decimals)}, short interest from ${fixed(reports[0]!.pct, 2)}% to ${fixed(reports.at(-1)!.pct, 2)}%.`}
        </title>
        {(
          [
            [view.price, (v: number) => `$${fixed(v, v < 2 ? 2 : v < 100 ? 1 : 0)}`],
            [view.short, (v: number) => `${fixed(v, v % 1 ? 1 : 0)}%`],
          ] as const
        ).map(([pane, label], i) =>
          pane.ticks.map((v) => (
            <g key={`${i}-${v}`}>
              <line className="sh-panel-grid" x1={0} x2={plot} y1={pane.y(v)} y2={pane.y(v)} />
              <text className="sh-panel-tick" x={plot + 8} y={pane.y(v) + 4}>
                {label(v)}
              </text>
            </g>
          )),
        )}
        {days.map(({ date, volume }) => (
          <line
            key={date}
            className="sh-panel-volume"
            x1={view.x(date)}
            x2={view.x(date)}
            y1={VOLUME.top + VOLUME.height}
            y2={view.volume.y(volume)}
            strokeWidth={Math.max(1, Math.min(8, (plot / days.length) * 0.6))}
          />
        ))}
        <path className="sh-panel-price" d={view.priceLine} />
        <path
          className="sh-panel-area"
          d={`${view.shortLine}V${base}H${view.x(reports[0]!.date)}Z`}
        />
        <path className="sh-panel-short" d={view.shortLine} />
        <text className="sh-panel-name" x={4} y={PRICE.top + 6}>
          Price
        </text>
        <text className="sh-panel-name" x={4} y={VOLUME.top - 2}>
          Volume
        </text>
        <text className="sh-panel-name" x={4} y={SHORT.top - 8}>
          Short interest
        </text>
        {view.months.map((month) => (
          <text key={month.x} className="sh-panel-tick" x={month.x} y={HEIGHT - 6}>
            {month.label}
          </text>
        ))}
        {at !== null && (
          <>
            <line
              className="sh-panel-cursor"
              x1={view.x(day.date)}
              x2={view.x(day.date)}
              y1={PRICE.top}
              y2={base}
            />
            <circle
              className="sh-panel-dot"
              cx={view.x(day.date)}
              cy={view.price.y(day.close)}
              r={4}
            />
            <circle
              className="sh-panel-dot sh-panel-dot--short"
              cx={view.x(report.date)}
              cy={view.short.y(report.pct)}
              r={4}
            />
          </>
        )}
      </svg>
    </>
  );
}
