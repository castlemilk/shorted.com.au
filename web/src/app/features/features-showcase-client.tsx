"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bell,
  GitBranch,
  Layers,
  Sigma,
  Sparkles,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import { observedRuns } from "@paprika/chart-kit";
import { seriesPath, type SeriesCurve } from "@paprika/chart-kit/series";
import {
  applyOverlayTransform,
  rollingCorrelation,
  type OverlayTransformFn,
} from "~/@/components/charts/chart-overlay-math";
import {
  DEMO_AI_BRIEFS,
  DEMO_CORRELATION_MATRIX,
  DEMO_CORRELATION_TICKERS,
  DEMO_DIVERGENCE_FEED,
  DEMO_PLS_SERIES,
  DEMO_SECTOR_WATERFALL,
  DEMO_SQUEEZE_RADAR,
  DEMO_TREEMAP_SECTORS,
  SHOWCASE_SNAPSHOT_LABEL,
} from "~/@/data/features-showcase-demo";
import { DigestOptInFormLazy } from "~/@/components/pulse/digest-opt-in-lazy";
import { cn } from "~/@/lib/utils";

type DemoOverlayMode =
  | "raw"
  | "sma"
  | "bollinger"
  | "zscore"
  | "roc_diff"
  | "drawdown"
  | "corr"
  | "rebased";

const OVERLAY_OPTIONS: ReadonlyArray<{
  id: DemoOverlayMode;
  label: string;
  formula: string;
}> = [
  { id: "raw", label: "Raw", formula: "Price (A$) + ASIC Short %" },
  { id: "sma", label: "SMA (8)", formula: "sma(shortPct, 8)" },
  { id: "bollinger", label: "Bollinger (8, 2σ)", formula: "bollinger(shortPct, 8, 2)" },
  { id: "zscore", label: "Z-Score (σ)", formula: "zScore(shortPct, 8)" },
  { id: "roc_diff", label: "Velocity (5d pp)", formula: "rateOfChange(shortPct, 5, 'diff')" },
  { id: "drawdown", label: "Drawdown (%)", formula: "drawdown(price)" },
  { id: "corr", label: "Rolling Corr", formula: "rollingCorrelation(price, shortPct, 8)" },
  { id: "rebased", label: "Rebased (100)", formula: "normalizedIndex(price, 100) vs peer" },
];

function buildSegmentedPath(
  points: ReadonlyArray<{ x: number; y: number | null }>,
  curve: SeriesCurve = "linear",
): string {
  const runs = observedRuns(
    points.map((pt, index) => ({ timestamp: index, value: pt.y })),
  );
  return runs
    .map((run) =>
      seriesPath(
        run.map((obs) => ({ x: points[obs.timestamp]!.x, y: obs.value })),
        curve,
      ),
    )
    .filter(Boolean)
    .join(" ");
}

function correlationTone(v: number): string {
  if (v >= 0.85) return "bg-amber-500/40 text-amber-100 border-amber-400/40";
  if (v >= 0.65) return "bg-amber-500/25 text-amber-200 border-amber-500/30";
  if (v >= 0.45) return "bg-amber-500/15 text-foreground border-border/80";
  return "bg-muted/40 text-muted-foreground border-border/60";
}

function treemapTone(shortPct: number): string {
  if (shortPct >= 9) return "bg-amber-500/20 border-amber-500/45 hover:border-amber-400";
  if (shortPct >= 6) return "bg-amber-500/12 border-amber-500/30 hover:border-amber-400/80";
  if (shortPct >= 4) return "bg-card border-border hover:border-primary/40";
  return "bg-muted/25 border-border/70 hover:border-primary/30";
}

const CHART_W = 560;
const CHART_H = 235;
const CHART_PAD = { top: 18, right: 44, bottom: 26, left: 42 } as const;
const CHART_PLOT_W = CHART_W - CHART_PAD.left - CHART_PAD.right;
const CHART_PLOT_H = CHART_H - CHART_PAD.top - CHART_PAD.bottom;
const PRICE_MIN = 2.6;
const PRICE_MAX = 4.2;

function xAt(i: number): number {
  return (
    CHART_PAD.left +
    (i / Math.max(1, DEMO_PLS_SERIES.length - 1)) * CHART_PLOT_W
  );
}

function yPriceAt(p: number): number {
  return (
    CHART_PAD.top +
    CHART_PLOT_H -
    ((p - PRICE_MIN) / (PRICE_MAX - PRICE_MIN)) * CHART_PLOT_H
  );
}

const MISSING_BANDS: ReadonlyArray<{ x: number; w: number }> = (() => {
  const out: Array<{ x: number; w: number }> = [];
  let i = 0;
  const step = CHART_PLOT_W / Math.max(1, DEMO_PLS_SERIES.length - 1);
  while (i < DEMO_PLS_SERIES.length) {
    if (DEMO_PLS_SERIES[i]!.shortPct === null) {
      const start = i;
      while (i < DEMO_PLS_SERIES.length && DEMO_PLS_SERIES[i]!.shortPct === null) i++;
      const x0 = xAt(start) - step * 0.45;
      const x1 = xAt(i - 1) + step * 0.45;
      out.push({ x: Math.max(CHART_PAD.left, x0), w: Math.max(6, x1 - x0) });
    } else {
      i++;
    }
  }
  return out;
})();

export function FeaturesShowcaseClient() {
  const [overlay, setOverlay] = useState<DemoOverlayMode>("bollinger");
  const [hoverIdx, setHoverIdx] = useState<number>(DEMO_PLS_SERIES.length - 1);
  const [activeWaterfall, setActiveWaterfall] = useState<string>("lithium");
  const [activeCorr, setActiveCorr] = useState<{ r: number; c: number }>({ r: 0, c: 1 });
  const [activeBrief, setActiveBrief] = useState<keyof typeof DEMO_AI_BRIEFS>("squeeze");

  const shortSeries = useMemo(
    () => DEMO_PLS_SERIES.map((p) => p.shortPct),
    [],
  );
  const priceSeries = useMemo(
    () => DEMO_PLS_SERIES.map((p) => p.price),
    [],
  );

  const computedOverlay = useMemo(() => {
    if (overlay === "corr") {
      return {
        line: rollingCorrelation(priceSeries, shortSeries, 8),
        bands: undefined,
        unitSuffix: "r",
      };
    }
    if (overlay === "drawdown" || overlay === "rebased") {
      return applyOverlayTransform(priceSeries, {
        fn: overlay as OverlayTransformFn,
        window: 8,
        base: 100,
      });
    }
    return applyOverlayTransform(shortSeries, {
      fn: overlay as OverlayTransformFn,
      window: overlay === "roc_diff" ? 5 : 8,
      k: 2,
    });
  }, [overlay, priceSeries, shortSeries]);

  const activePoint = DEMO_PLS_SERIES[hoverIdx] ?? DEMO_PLS_SERIES[DEMO_PLS_SERIES.length - 1]!;
  const activeOverlayVal = computedOverlay.line[hoverIdx] ?? null;
  const activeOption = OVERLAY_OPTIONS.find((o) => o.id === overlay) ?? OVERLAY_OPTIONS[0]!;

  const W = CHART_W;
  const H = CHART_H;
  const pad = CHART_PAD;
  const plotW = CHART_PLOT_W;
  const plotH = CHART_PLOT_H;

  const isOscillator =
    overlay === "zscore" ||
    overlay === "roc_diff" ||
    overlay === "drawdown" ||
    overlay === "corr" ||
    overlay === "rebased";

  const yDomain = useMemo(() => {
    if (isOscillator) {
      const vals = computedOverlay.line.filter(
        (v): v is number => v !== null && Number.isFinite(v),
      );
      if (overlay === "corr") return { min: -1, max: 1 };
      if (!vals.length) return { min: 0, max: 1 };
      const lo = Math.min(...vals);
      const hi = Math.max(...vals);
      const span = Math.max(0.5, hi - lo);
      return { min: lo - span * 0.14, max: hi + span * 0.14 };
    }
    const vals: number[] = [];
    for (const v of shortSeries) if (v !== null) vals.push(v);
    if (computedOverlay.bands) {
      for (const v of computedOverlay.bands.upper) if (v !== null) vals.push(v);
      for (const v of computedOverlay.bands.lower) if (v !== null) vals.push(v);
    }
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const span = Math.max(1, hi - lo);
    return { min: Math.max(0, lo - span * 0.12), max: hi + span * 0.12 };
  }, [computedOverlay, isOscillator, overlay, shortSeries]);

  const yAt = (v: number | null): number | null => {
    if (v === null || !Number.isFinite(v)) return null;
    const ratio = (v - yDomain.min) / Math.max(1e-9, yDomain.max - yDomain.min);
    return pad.top + plotH - ratio * plotH;
  };

  const shortPath = buildSegmentedPath(
    DEMO_PLS_SERIES.map((p, i) => ({ x: xAt(i), y: yAt(p.shortPct) })),
  );
  const pricePath = buildSegmentedPath(
    DEMO_PLS_SERIES.map((p, i) => ({ x: xAt(i), y: yPriceAt(p.price) })),
  );
  const overlayLinePath = buildSegmentedPath(
    computedOverlay.line.map((v, i) => ({ x: xAt(i), y: yAt(v) })),
  );

  // Shaded Bollinger envelope polygon segments
  let bandAreaPath = "";
  if (computedOverlay.bands) {
    const { upper, lower } = computedOverlay.bands;
    const segments: string[] = [];
    let i = 0;
    while (i < upper.length) {
      while (i < upper.length && (upper[i] === null || lower[i] === null)) i++;
      const start = i;
      while (i < upper.length && upper[i] !== null && lower[i] !== null) i++;
      if (i - start >= 2) {
        const topPts = [];
        const botPts = [];
        for (let k = start; k < i; k++) {
          topPts.push(`${xAt(k).toFixed(1)},${yAt(upper[k]!)!.toFixed(1)}`);
          botPts.unshift(`${xAt(k).toFixed(1)},${yAt(lower[k]!)!.toFixed(1)}`);
        }
        segments.push(`M${topPts.join(" L")} L${botPts.join(" L")} Z`);
      }
    }
    bandAreaPath = segments.join(" ");
  }

  const missingBands = MISSING_BANDS;

  // Waterfall cumulative steps (Paprika ContributionWaterfall pattern)
  const waterfallSteps = useMemo(() => {
    let running = 0;
    return DEMO_SECTOR_WATERFALL.map((item) => {
      if (item.isTotal) {
        return { ...item, start: 0, end: running };
      }
      const start = running;
      running = Number((running + item.deltaPp).toFixed(2));
      return { ...item, start, end: running };
    });
  }, []);

  const wfActive =
    waterfallSteps.find((w) => w.id === activeWaterfall) ?? waterfallSteps[0]!;
  const brief = DEMO_AI_BRIEFS[activeBrief];

  return (
    <div className="space-y-6">
      {/* Sticky-feel interactive Overlay Math control bar */}
      <div className="rounded-xl border border-border bg-card/80 backdrop-blur-sm p-3.5 sm:p-4 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sigma className="h-4 w-4 text-primary" aria-hidden />
            <span className="font-mono text-xs font-semibold uppercase tracking-[0.12em] text-foreground">
              Interactive Overlay Math Engine
            </span>
            <span className="hidden sm:inline font-mono text-[11px] text-muted-foreground">
              — {activeOption.formula}
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background/80 px-2.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            {SHOWCASE_SNAPSHOT_LABEL}
          </span>
        </div>

        <div
          className="flex flex-wrap gap-1.5"
          role="group"
          aria-label="Overlay math function selector"
        >
          {OVERLAY_OPTIONS.map((opt) => {
            const active = opt.id === overlay;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                onClick={() => setOverlay(opt.id)}
                className={cn(
                  "rounded-md border px-2.5 py-1.5 font-mono text-xs transition-all",
                  active
                    ? "border-primary bg-primary text-primary-foreground font-semibold shadow-sm"
                    : "border-border bg-background/70 text-muted-foreground hover:text-foreground hover:border-primary/40",
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* True CSS Masonry Grid of 8 live interactive Paprika-style dashboard cards */}
      <div className="columns-1 md:columns-2 xl:columns-3 gap-5 [column-fill:_balance]">
        {/* CARD 1 (Tall Hero Chart): Dual-Axis Price + Short Interest + Overlay Math + Paprika Missing Hatch */}
        <article className="break-inside-avoid mb-5 rounded-xl border border-primary/30 bg-card p-5 shadow-sm transition-transform duration-200 hover:-translate-y-0.5">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
                Dual-Axis + Overlay Math
              </p>
              <h3 className="text-base font-semibold text-foreground mt-0.5">
                PLS · Price vs ASIC Short Interest
              </h3>
            </div>
            <Link
              href="/shorts/PLS"
              prefetch={false}
              className="font-mono text-[11px] text-primary hover:underline whitespace-nowrap shrink-0"
            >
              Live PLS →
            </Link>
          </div>

          {/* Synchronized readout strip */}
          <div className="grid grid-cols-3 gap-2 rounded-lg border border-border/70 bg-background/70 px-3 py-2 mb-3 font-mono text-xs tabular-nums">
            <div>
              <div className="text-[10px] text-muted-foreground">{activePoint.date}</div>
              <div className="font-semibold text-foreground">
                A${activePoint.price.toFixed(2)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-muted-foreground">Short %</div>
              <div className="font-semibold text-amber-400">
                {activePoint.shortPct === null
                  ? "Missing"
                  : `${activePoint.shortPct.toFixed(1)}%`}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-muted-foreground">{activeOption.label}</div>
              <div className="font-semibold text-sky-400">
                {activeOverlayVal === null
                  ? "—"
                  : `${activeOverlayVal >= 0 && isOscillator ? "+" : ""}${activeOverlayVal.toFixed(2)}${computedOverlay.unitSuffix ?? (isOscillator ? "" : "%")}`}
              </div>
            </div>
          </div>

          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-auto select-none"
            role="img"
            aria-label="Interactive PLS short interest and overlay math chart"
            onMouseMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              const relX = ((e.clientX - rect.left) / rect.width) * W;
              const t = Math.max(0, Math.min(1, (relX - pad.left) / plotW));
              setHoverIdx(Math.round(t * (DEMO_PLS_SERIES.length - 1)));
            }}
          >
            <defs>
              <pattern
                id="paprika-missing-hatch"
                width="6"
                height="6"
                patternUnits="userSpaceOnUse"
                patternTransform="rotate(45)"
              >
                <line
                  x1="0"
                  y1="0"
                  x2="0"
                  y2="6"
                  stroke="currentColor"
                  strokeOpacity="0.22"
                  strokeWidth="2"
                />
              </pattern>
            </defs>

            {/* Horizontal grid lines */}
            {[0, 0.33, 0.66, 1].map((frac) => {
              const y = pad.top + frac * plotH;
              const val = yDomain.max - frac * (yDomain.max - yDomain.min);
              return (
                <g key={frac}>
                  <line
                    x1={pad.left}
                    x2={W - pad.right}
                    y1={y}
                    y2={y}
                    stroke="currentColor"
                    strokeOpacity="0.1"
                    strokeDasharray="2 3"
                  />
                  <text
                    x={pad.left - 6}
                    y={y + 3}
                    textAnchor="end"
                    className="fill-muted-foreground font-mono text-[9px]"
                  >
                    {val.toFixed(1)}
                  </text>
                </g>
              );
            })}

            {/* Paprika-style missing-data hatch bands (distinct from zero) */}
            {!isOscillator &&
              missingBands.map((b, idx) => (
                <rect
                  key={idx}
                  x={b.x}
                  y={pad.top}
                  width={b.w}
                  height={plotH}
                  fill="url(#paprika-missing-hatch)"
                />
              ))}

            {/* Bollinger band envelope */}
            {bandAreaPath && (
              <path
                d={bandAreaPath}
                fill="rgb(56 189 248 / 0.14)"
                stroke="rgb(56 189 248 / 0.45)"
                strokeWidth="1"
              />
            )}

            {/* Price context line (right axis) in non-oscillator modes */}
            {!isOscillator && (
              <path
                d={pricePath}
                fill="none"
                stroke="rgb(148 163 184 / 0.55)"
                strokeWidth="1.5"
                strokeDasharray="3 3"
              />
            )}

            {/* Primary ASIC short % series (or oscillator series) */}
            {!isOscillator && (
              <path
                d={shortPath}
                fill="none"
                stroke="rgb(245 158 11)"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Computed Overlay Math line */}
            {overlay !== "raw" && overlayLinePath && (
              <path
                d={overlayLinePath}
                fill="none"
                stroke="rgb(56 189 248)"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Zero reference line for signed oscillators */}
            {(overlay === "zscore" || overlay === "roc_diff" || overlay === "corr") &&
              yAt(0) !== null && (
                <line
                  x1={pad.left}
                  x2={W - pad.right}
                  y1={yAt(0)!}
                  y2={yAt(0)!}
                  stroke="currentColor"
                  strokeOpacity="0.35"
                  strokeDasharray="4 3"
                />
              )}

            {/* Synchronized vertical hover crosshair */}
            <line
              x1={xAt(hoverIdx)}
              x2={xAt(hoverIdx)}
              y1={pad.top}
              y2={pad.top + plotH}
              stroke="rgb(245 158 11 / 0.65)"
              strokeWidth="1"
            />
            {!isOscillator && yAt(activePoint.shortPct) !== null && (
              <circle
                cx={xAt(hoverIdx)}
                cy={yAt(activePoint.shortPct)!}
                r="4"
                fill="rgb(245 158 11)"
                stroke="rgb(15 23 42)"
                strokeWidth="1.5"
              />
            )}
            {overlay !== "raw" && yAt(activeOverlayVal) !== null && (
              <circle
                cx={xAt(hoverIdx)}
                cy={yAt(activeOverlayVal)!}
                r="4"
                fill="rgb(56 189 248)"
                stroke="rgb(15 23 42)"
                strokeWidth="1.5"
              />
            )}

            {/* X-axis endpoints */}
            <text
              x={pad.left}
              y={H - 6}
              className="fill-muted-foreground font-mono text-[9px]"
            >
              {DEMO_PLS_SERIES[0]!.date}
            </text>
            <text
              x={W - pad.right}
              y={H - 6}
              textAnchor="end"
              className="fill-muted-foreground font-mono text-[9px]"
            >
              {DEMO_PLS_SERIES[DEMO_PLS_SERIES.length - 1]!.date}
            </text>
          </svg>

          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-muted-foreground">
            <span className="inline-flex items-center gap-3">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-500" />
                ASIC Short %
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-sky-400" />
                {activeOption.label}
              </span>
            </span>
            <span>Hatched band = missing report (≠ 0)</span>
          </div>
        </article>

        {/* CARD 2 (Paprika ContributionWaterfall): 30d Sector Short Contribution */}
        <article className="break-inside-avoid mb-5 rounded-xl border border-border bg-card p-5 shadow-sm transition-transform duration-200 hover:-translate-y-0.5">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
                Paprika Waterfall Pattern
              </p>
              <h3 className="text-base font-semibold text-foreground mt-0.5">
                30-Day Sector Short Contribution
              </h3>
            </div>
            <span className="font-mono text-xs tabular-nums text-amber-400 whitespace-nowrap shrink-0">
              {wfActive.label}: {wfActive.deltaPp >= 0 ? "+" : ""}
              {wfActive.deltaPp.toFixed(2)}pp
            </span>
          </div>

          <svg
            viewBox="0 0 420 175"
            className="w-full h-auto"
            role="img"
            aria-label="30-day sector short interest contribution waterfall"
          >
            {(() => {
              const wfTop = 16;
              const wfBot = 142;
              const wfH = wfBot - wfTop;
              const lo = -1.5;
              const hi = 6.0;
              const yScale = (v: number) => wfBot - ((v - lo) / (hi - lo)) * wfH;
              const colW = 390 / waterfallSteps.length;
              return (
                <>
                  <line
                    x1="20"
                    x2="410"
                    y1={yScale(0)}
                    y2={yScale(0)}
                    stroke="currentColor"
                    strokeOpacity="0.25"
                  />
                  {waterfallSteps.map((step, idx) => {
                    const x = 22 + idx * colW + 4;
                    const bw = Math.max(12, colW - 8);
                    const y1 = yScale(Math.max(step.start, step.end));
                    const y2 = yScale(Math.min(step.start, step.end));
                    const bh = Math.max(3, y2 - y1);
                    const fill = step.isTotal
                      ? "rgb(245 158 11)"
                      : step.deltaPp >= 0
                        ? "rgb(248 113 113)"
                        : "rgb(52 211 153)";
                    const selected = step.id === activeWaterfall;
                    return (
                      <g
                        key={step.id}
                        className="cursor-pointer"
                        onMouseEnter={() => setActiveWaterfall(step.id)}
                        onClick={() => setActiveWaterfall(step.id)}
                      >
                        {idx < waterfallSteps.length - 1 && !step.isTotal && (
                          <line
                            x1={x + bw}
                            x2={x + colW}
                            y1={yScale(step.end)}
                            y2={yScale(step.end)}
                            stroke="currentColor"
                            strokeOpacity="0.3"
                            strokeDasharray="2 2"
                          />
                        )}
                        <rect
                          x={x}
                          y={y1}
                          width={bw}
                          height={bh}
                          rx="2"
                          fill={fill}
                          fillOpacity={selected ? 1 : 0.78}
                          stroke={selected ? "white" : "none"}
                          strokeWidth="1.2"
                        />
                        <text
                          x={x + bw / 2}
                          y={Math.max(11, y1 - 4)}
                          textAnchor="middle"
                          className="fill-foreground font-mono text-[8.5px]"
                        >
                          {step.deltaPp >= 0 ? "+" : ""}
                          {step.deltaPp.toFixed(1)}
                        </text>
                        <text
                          x={x + bw / 2}
                          y={162}
                          textAnchor="middle"
                          className="fill-muted-foreground font-mono text-[8.5px]"
                        >
                          {step.label}
                        </text>
                      </g>
                    );
                  })}
                </>
              );
            })()}
          </svg>
        </article>

        {/* CARD 3: Short-Squeeze Days-to-Cover Radar */}
        <article className="break-inside-avoid mb-5 rounded-xl border border-border bg-card p-5 shadow-sm transition-transform duration-200 hover:-translate-y-0.5">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
                Liquidity &amp; Unwind Radar
              </p>
              <h3 className="text-base font-semibold text-foreground mt-0.5">
                Short-Squeeze Candidates
              </h3>
            </div>
            <Link
              href="/calculators/short-squeeze"
              prefetch={false}
              className="font-mono text-[11px] text-primary hover:underline whitespace-nowrap shrink-0"
            >
              Simulator →
            </Link>
          </div>

          <div className="space-y-2">
            {DEMO_SQUEEZE_RADAR.map((row) => {
              const min = Math.min(...row.spark);
              const max = Math.max(...row.spark);
              const sparkPath = row.spark
                .map((v, i) => {
                  const sx = (i / (row.spark.length - 1)) * 56;
                  const sy = 18 - ((v - min) / Math.max(0.1, max - min)) * 14;
                  return `${i === 0 ? "M" : "L"}${sx.toFixed(1)},${sy.toFixed(1)}`;
                })
                .join(" ");
              return (
                <Link
                  key={row.code}
                  href={`/shorts/${row.code}`}
                  prefetch={false}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border/70 bg-background/60 px-3 py-2 hover:border-primary/40 transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-foreground">
                        {row.code}
                      </span>
                      <span className="text-[11px] text-muted-foreground truncate">
                        {row.sector}
                      </span>
                    </div>
                    <div className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      {row.dtc.toFixed(1)}d DTC
                    </div>
                  </div>
                  <svg viewBox="0 0 56 22" className="w-14 h-5 shrink-0" aria-hidden>
                    <path
                      d={sparkPath}
                      fill="none"
                      stroke={row.change30d >= 0 ? "rgb(248 113 113)" : "rgb(52 211 153)"}
                      strokeWidth="1.7"
                      strokeLinecap="round"
                    />
                  </svg>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="text-xs font-semibold text-foreground">
                      {row.shortPct.toFixed(1)}%
                    </div>
                    <div
                      className={cn(
                        "text-[10px] inline-flex items-center gap-0.5",
                        row.change30d >= 0 ? "text-red-400" : "text-emerald-400",
                      )}
                    >
                      {row.change30d >= 0 ? (
                        <TrendingUp className="h-2.5 w-2.5" aria-hidden />
                      ) : (
                        <TrendingDown className="h-2.5 w-2.5" aria-hidden />
                      )}
                      {row.change30d >= 0 ? "+" : ""}
                      {row.change30d.toFixed(1)}pp
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </article>

        {/* CARD 4 (Paprika CorrelationMatrix): Cross-Stock Short Correlation Heatmap */}
        <article className="break-inside-avoid mb-5 rounded-xl border border-border bg-card p-5 shadow-sm transition-transform duration-200 hover:-translate-y-0.5">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
                Paprika Matrix Pattern
              </p>
              <h3 className="text-base font-semibold text-foreground mt-0.5">
                ASX Short-Interest Correlation
              </h3>
            </div>
            <span className="font-mono text-xs tabular-nums text-primary whitespace-nowrap shrink-0">
              {DEMO_CORRELATION_TICKERS[activeCorr.r]} ×{" "}
              {DEMO_CORRELATION_TICKERS[activeCorr.c]}:{" "}
              {DEMO_CORRELATION_MATRIX[activeCorr.r]![activeCorr.c]!.toFixed(2)}
            </span>
          </div>

          <div className="grid grid-cols-6 gap-1 font-mono text-[11px] tabular-nums">
            <div />
            {DEMO_CORRELATION_TICKERS.map((t) => (
              <div
                key={`col-${t}`}
                className="text-center text-[10px] text-muted-foreground py-1"
              >
                {t}
              </div>
            ))}
            {DEMO_CORRELATION_TICKERS.map((rowTicker, r) => (
              <div key={`row-${rowTicker}`} className="contents">
                <div className="flex items-center text-[10px] text-muted-foreground pr-1">
                  {rowTicker}
                </div>
                {DEMO_CORRELATION_MATRIX[r]!.map((val, c) => {
                  const selected = activeCorr.r === r && activeCorr.c === c;
                  return (
                    <button
                      key={`${r}-${c}`}
                      type="button"
                      onMouseEnter={() => setActiveCorr({ r, c })}
                      onFocus={() => setActiveCorr({ r, c })}
                      className={cn(
                        "rounded border py-2 text-center text-[10px] font-semibold transition-all",
                        correlationTone(val),
                        selected && "ring-1 ring-primary",
                      )}
                    >
                      {val.toFixed(2)}
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <p className="mt-2.5 text-[11px] text-muted-foreground">
            Spot crowded thematic pairs where hedge-fund positioning moves in lockstep.
          </p>
        </article>

        {/* CARD 5: Smart-Money Convergence & Divergence Feed */}
        <article className="break-inside-avoid mb-5 rounded-xl border border-border bg-card p-5 shadow-sm transition-transform duration-200 hover:-translate-y-0.5">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
                Register vs Shorts
              </p>
              <h3 className="text-base font-semibold text-foreground mt-0.5">
                Smart-Money Divergence Feed
              </h3>
            </div>
            <Link
              href="/pulse/divergence"
              prefetch={false}
              className="font-mono text-[11px] text-primary hover:underline whitespace-nowrap shrink-0"
            >
              Live feed →
            </Link>
          </div>

          <div className="space-y-2.5">
            {DEMO_DIVERGENCE_FEED.map((item) => (
              <div
                key={`${item.code}-${item.filingType}`}
                className="rounded-lg border border-border/70 bg-background/60 p-3 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-foreground">
                      {item.code}
                    </span>
                    <span className="rounded bg-primary/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-primary">
                      {item.filingType}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] tabular-nums text-amber-400">
                    {item.shortPct.toFixed(1)}% short
                  </span>
                </div>
                <p className="text-xs text-foreground">{item.signal}</p>
                <p className="font-mono text-[10px] text-muted-foreground">
                  {item.actor}
                </p>
              </div>
            ))}
          </div>
        </article>

        {/* CARD 6: Sector Short Concentration Treemap */}
        <article className="break-inside-avoid mb-5 rounded-xl border border-border bg-card p-5 shadow-sm transition-transform duration-200 hover:-translate-y-0.5">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary">
                Industry Heat
              </p>
              <h3 className="text-base font-semibold text-foreground mt-0.5">
                ASX Sector Treemap
              </h3>
            </div>
            <Link
              href="/industry"
              prefetch={false}
              className="font-mono text-[11px] text-primary hover:underline whitespace-nowrap shrink-0"
            >
              Explore →
            </Link>
          </div>

          <div className="grid grid-cols-6 gap-1.5">
            {DEMO_TREEMAP_SECTORS.map((sec, idx) => (
              <Link
                key={sec.slug}
                href={`/industry/${sec.slug}`}
                prefetch={false}
                className={cn(
                  "rounded-lg border p-2.5 flex flex-col justify-between transition-colors",
                  treemapTone(sec.avgShortPct),
                  idx === 0
                    ? "col-span-4 min-h-[84px]"
                    : idx === 1
                      ? "col-span-2 min-h-[84px]"
                      : idx < 4
                        ? "col-span-3 min-h-[68px]"
                        : "col-span-3 min-h-[60px]",
                )}
              >
                <div className="text-[11px] font-medium text-foreground leading-tight">
                  {sec.name}
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 font-mono tabular-nums mt-2">
                  <span className="text-xs font-bold text-amber-400">
                    {sec.avgShortPct.toFixed(1)}%
                  </span>
                  <span className="text-[10px] text-muted-foreground whitespace-nowrap">
                    {sec.leader}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        </article>

        {/* CARD 7: Interactive AI Short-Thesis Brief Preview */}
        <article className="break-inside-avoid mb-5 rounded-xl border border-primary/25 bg-card p-5 shadow-sm transition-transform duration-200 hover:-translate-y-0.5">
          <div className="flex items-start justify-between gap-2 mb-3">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary flex items-center gap-1.5">
                <Sparkles className="h-3 w-3" aria-hidden />
                AI Research Assistant
              </p>
              <h3 className="text-base font-semibold text-foreground mt-0.5">
                1-Click Cited Short Briefs
              </h3>
            </div>
            <Link
              href="/chat"
              prefetch={false}
              className="font-mono text-[11px] text-primary hover:underline whitespace-nowrap shrink-0"
            >
              Open Chat →
            </Link>
          </div>

          <div className="flex flex-wrap gap-1.5 mb-3">
            {(Object.keys(DEMO_AI_BRIEFS) as Array<keyof typeof DEMO_AI_BRIEFS>).map(
              (key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveBrief(key)}
                  className={cn(
                    "rounded-md border px-2 py-1 font-mono text-[10px] transition-colors",
                    activeBrief === key
                      ? "border-primary/50 bg-primary/15 text-primary font-semibold"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {DEMO_AI_BRIEFS[key].label}
                </button>
              ),
            )}
          </div>

          <div className="rounded-lg border border-border/70 bg-background/70 p-3 space-y-2">
            <p className="text-xs font-semibold text-foreground">{brief.headline}</p>
            <ul className="space-y-1.5 text-xs text-muted-foreground leading-relaxed">
              {brief.bullets.map((b) => (
                <li key={b} className="flex items-start gap-1.5">
                  <span className="text-primary mt-0.5">•</span>
                  <span>{b}</span>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-1.5 pt-1 border-t border-border/60">
              {brief.citations.map((c) => (
                <span
                  key={c}
                  className="rounded bg-muted/60 px-1.5 py-0.5 font-mono text-[9.5px] text-muted-foreground"
                >
                  {c}
                </span>
              ))}
            </div>
          </div>
        </article>

        {/* CARD 8: Automated Email Alerts + Weekly Digest Lead Capture */}
        <article className="break-inside-avoid mb-5 rounded-xl border border-border bg-card p-5 shadow-sm transition-transform duration-200 hover:-translate-y-0.5 space-y-3.5">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-primary flex items-center gap-1.5">
                <Bell className="h-3 w-3" aria-hidden />
                Alerts &amp; Weekly Digest
              </p>
              <h3 className="text-base font-semibold text-foreground mt-0.5">
                Never Miss a Short-Interest Spike
              </h3>
            </div>
            <Link
              href="/alerts"
              prefetch={false}
              className="font-mono text-[11px] text-primary hover:underline whitespace-nowrap shrink-0"
            >
              Manage →
            </Link>
          </div>

          <div className="space-y-1.5 font-mono text-[11px]">
            <div className="flex items-center justify-between rounded border border-border/70 bg-background/60 px-2.5 py-1.5">
              <span className="text-foreground">PLS · Short % drops &gt; 1.5pp</span>
              <span className="text-emerald-400">Daily</span>
            </div>
            <div className="flex items-center justify-between rounded border border-border/70 bg-background/60 px-2.5 py-1.5">
              <span className="text-foreground">BOE · Short % exceeds 20%</span>
              <span className="text-amber-400">Active</span>
            </div>
            <div className="flex items-center justify-between rounded border border-border/70 bg-background/60 px-2.5 py-1.5">
              <span className="text-foreground">Materials · Enters Top 10</span>
              <span className="text-sky-400">MCP / Email</span>
            </div>
          </div>

          <div className="pt-2 border-t border-border/70 space-y-1.5">
            <p className="text-xs text-muted-foreground">
              Get the free Sunday ASX Short-Squeeze Digest straight to your inbox:
            </p>
            <DigestOptInFormLazy
              source="features"
              compact
              className="[&>div]:!flex-col [&>div]:!items-stretch [&>div>div]:min-w-0 [&_button]:w-full"
            />
          </div>
        </article>
      </div>

      {/* Workspace Portability & Paprika Architecture Strip */}
      <div className="rounded-xl border border-border bg-card/60 p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <div className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-primary">
            <Layers className="h-3.5 w-3.5" aria-hidden />
            Portable Workspaces · Cross-Widget Cursor Sync · YAML / JSON Export
          </div>
          <h3 className="text-lg font-semibold text-foreground">
            Build once, share anywhere, reuse every preset
          </h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Bind global <code className="font-mono text-xs text-foreground">$stock</code> and{" "}
            <code className="font-mono text-xs text-foreground">$period</code> variables across
            every tile, synchronize hover crosshairs across charts, and export or import full
            dashboard definitions in YAML or JSON.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            href="/dashboards"
            prefetch={false}
            className="inline-flex h-10 items-center gap-1.5 rounded-md bg-primary px-4 font-mono text-xs font-semibold text-primary-foreground hover:bg-primary/90 transition-colors"
          >
            Open Live Dashboards
            <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </Link>
          <Link
            href="/templates"
            prefetch={false}
            className="inline-flex h-10 items-center gap-1.5 rounded-md border border-border bg-background px-4 font-mono text-xs font-medium text-foreground hover:bg-muted transition-colors"
          >
            <GitBranch className="h-3.5 w-3.5" aria-hidden />
            Browse Templates
          </Link>
        </div>
      </div>
    </div>
  );
}
