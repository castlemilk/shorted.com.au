"use client";

import { useEffect, useId, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { REST, type FlowBox, type FlowLayout, type Ruler } from "~/@/lib/uplift/flow-layout";
import { cx } from "../format";

/** Under this width a chart of four columns shows two at a time. */
export const PAIR_BELOW = 720;
/** From this width the figures stand beside the chart. */
export const SIDE_FROM = 1120;
/** What they take from it. */
export const SIDE = 340 + 24;

/** Wider than any of the site's faces sets it, for where nothing can measure. */
const guess: Ruler = (text) => text.length * 8.6;

/**
 * Measures words in the face the boxes use, and again once that face has loaded. The boxes set
 * every digit as wide as a 0, in a name as in a figure ("12 others"), and a canvas does not.
 */
export function useRuler(host: HTMLElement | null): Ruler {
  const [loaded, setLoaded] = useState(0);
  useEffect(() => {
    let gone = false;
    void document.fonts?.ready.then(() => {
      if (!gone) setLoaded((count) => count + 1);
    });
    return () => void (gone = true);
  }, []);
  return useMemo(() => {
    void loaded;
    const pen = host ? document.createElement("canvas").getContext("2d") : null;
    if (!pen || !host) return guess;
    pen.font = `600 14.5px ${getComputedStyle(host).fontFamily}`;
    const known = new Map<string, number>();
    return (text) => {
      let width = known.get(text);
      if (width === undefined) known.set(text, (width = Math.ceil(pen.measureText(text.replace(/\d/g, "0")).width) + 1));
      return width;
    };
  }, [host, loaded]);
}

export function useWidth(host: HTMLElement | null): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!host) return;
    setWidth(host.clientWidth);
    if (typeof ResizeObserver === "undefined") return;
    const watch = new ResizeObserver(() => setWidth(host.clientWidth));
    watch.observe(host);
    return () => watch.disconnect();
  }, [host]);
  return width || 1180;
}

interface FlowStageProps {
  drawing: FlowLayout;
  /** What each column is. */
  titles: readonly string[];
  pair?: boolean;
  /** How strongly a box wears its colour. */
  look: (box: FlowBox) => "solid" | "deep" | undefined;
  /** What a box's count is a count of: "175 stakes". */
  say: (count: number) => string;
  isPicked?: (box: FlowBox) => boolean;
  /** Left out where there is nothing to choose: the boxes are then no buttons. */
  onPick?: (box: FlowBox) => void;
  /** Lets the last choice go. Left out while nothing is chosen. */
  onBack?: () => void;
}

/** What a column has no room for is several names, and what is counted elsewhere has no stream of its own. */
const canPick = (box: FlowBox) => box.id !== REST && !(box.aside && box.broken);

/** A flow as it was laid out: the streams, the boxes over them, and the keys between the boxes. */
export function FlowStage({ drawing, titles, pair, look, say, isPicked, onPick, onBack }: FlowStageProps) {
  const id = useId();
  const stage = useRef<HTMLDivElement>(null);
  const [over, setOver] = useState<string | null>(null);
  /** The box the Tab key lands on in each column: the last one the arrows reached. */
  const [stops, setStops] = useState<Record<number, string>>({});
  const open = drawing.boxes.filter((box) => onPick && canPick(box));

  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape" && onBack) {
      event.preventDefault();
      onBack();
      return;
    }
    const from = (event.target as HTMLElement).closest<HTMLElement>("[data-box]")?.dataset.box;
    const here = open.find((box) => box.key === from);
    const [down, along] = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] }[event.key] ?? [0, 0];
    if (!here || (!down && !along)) return;
    event.preventDefault();
    const column = open.filter((box) => box.column === here.column + along!);
    // Across, the keys follow the thickest stream.
    const ends = drawing.streams.flatMap(({ from: left, to: right }) =>
      along === 1 && left === here.key ? [right] : along === -1 && right === here.key ? [left] : [],
    );
    const next = down ? column[column.indexOf(here) + down] : column.find((box) => box.key === ends.find((end) => !end.endsWith(`|${REST}`)));
    if (!next) return;
    setStops((held) => ({ ...held, [next.column]: next.key }));
    stage.current?.querySelector<HTMLElement>(`[data-box="${next.key}"]`)?.focus();
  };

  const tabStops = new Set(
    drawing.columns.map((_, column) => {
      const boxes = open.filter((box) => box.column === column);
      return (boxes.find((box) => box.key === stops[column]) ?? boxes.find((box) => !box.aside) ?? boxes[0])?.key;
    }),
  );
  const shades = new Map(
    drawing.streams.map((stream) => [[stream.gap, stream.kind, stream.into, ...stream.shade].join("-"), stream] as const),
  );
  const shadeOf = ({ gap, kind, into, shade }: FlowLayout["streams"][number]) => `${id}-${[gap, kind, into, ...shade].join("-")}`;

  return (
    <>
      {titles.some(Boolean) && (
        <div className="sh-flow-heads" aria-hidden>
          {drawing.columns.map(({ x, width }, column) => (
            <span key={titles[column]} style={{ left: x, width }}>
              {titles[column]}
            </span>
          ))}
        </div>
      )}
      {/* The keys move between the buttons inside, which take the focus. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
      <div
        ref={stage}
        className={cx("sh-flow-stage", pair && "is-pair")}
        role="group"
        aria-label={onPick ? "Flow chart. Arrow keys move between names, Enter chooses one and Escape steps back." : "Flow chart"}
        style={{ height: drawing.height }}
        onKeyDown={onPick && keys}
        onPointerLeave={() => setOver(null)}
        onBlur={() => setOver(null)}
      >
        <svg width={drawing.width} height={drawing.height} viewBox={`0 0 ${drawing.width} ${drawing.height}`} aria-hidden>
          <defs>
            {[...shades.values()].map((stream) => {
              const { x, width } = drawing.columns[stream.gap]!;
              return (
                <linearGradient
                  key={shadeOf(stream)}
                  id={shadeOf(stream)}
                  gradientUnits="userSpaceOnUse"
                  x1={x + width}
                  x2={drawing.columns[stream.gap + 1]!.x}
                  y1={0}
                  y2={0}
                >
                  <stop offset={0} data-kind={stream.kind} style={{ "--at": `${stream.shade[0]}%` } as CSSProperties} />
                  <stop offset={1} data-kind={stream.into} style={{ "--at": `${stream.shade[1]}%` } as CSSProperties} />
                </linearGradient>
              );
            })}
          </defs>
          <Hatch id={`${id}-hatch`} />
          {drawing.streams.map((stream) => (
            <path
              key={`${stream.from}${stream.to}${stream.kind}`}
              d={stream.path}
              fill={`url(#${stream.kind === "loss" ? `${id}-hatch` : shadeOf(stream)})`}
              className={cx("sh-flow-stream", over !== null && over !== stream.from && over !== stream.to && "is-back")}
            />
          ))}
        </svg>
        {drawing.boxes.map((box) => (
          <Box
            key={box.key}
            box={box}
            look={look(box)}
            say={say}
            pressed={isPicked?.(box) ?? false}
            tabbable={tabStops.has(box.key)}
            onPick={
              onPick && canPick(box)
                ? () => {
                    setOver(null);
                    onPick(box);
                  }
                : undefined
            }
            onOver={() => setOver(box.aside ? null : box.key)}
          />
        ))}
      </div>
    </>
  );
}

/** The stripes of a stream that stands for what is missing. */
export function Hatch({ id }: { id: string }) {
  return (
    <pattern id={id} width={9} height={9} patternUnits="userSpaceOnUse" data-kind="loss">
      <rect width={9} height={9} className="sh-flow-hatch-far" />
      <path d="M-1 1 1-1M0 9 9 0M8 10 10 8" className="sh-flow-hatch" />
    </pattern>
  );
}

function Box({
  box,
  look,
  say,
  pressed,
  tabbable,
  onPick,
  onOver,
}: {
  box: FlowBox;
  look: "solid" | "deep" | undefined;
  say: (count: number) => string;
  pressed: boolean;
  tabbable: boolean;
  onPick?: () => void;
  onOver: () => void;
}) {
  const shared = {
    className: cx(
      "sh-flow-box",
      box.inline && "is-line",
      box.aside && "is-aside",
      box.broken && "is-broken",
      look === "solid" && !box.aside && "is-solid",
      look === "deep" && "is-deep",
    ),
    style: { left: box.x, top: box.y, width: box.width, height: box.height } as CSSProperties,
    "data-box": box.key,
    "data-kind": box.lead ?? undefined,
    onPointerEnter: onOver,
    title: box.lines.join(" ") === box.name ? undefined : box.name,
  };
  const words = (
    <>
      {look !== "solid" &&
        box.mix.map((part) => (
          <i key={`${part.kind}${part.y}`} data-kind={part.kind} style={{ top: part.y, height: Math.max(part.height, 1) }} aria-hidden />
        ))}
      <span className="sh-flow-name">
        {box.lines.map((line) => (
          <span key={line}>{line}</span>
        ))}
      </span>
      {box.figure && <span className="sh-flow-figure">{box.figure}</span>}
    </>
  );
  if (!onPick) return <div {...shared}>{words}</div>;
  return (
    <button
      type="button"
      {...shared}
      aria-pressed={pressed}
      aria-label={box.aside ? box.name : [box.name, box.figure, say(box.count)].filter(Boolean).join(", ")}
      tabIndex={tabbable ? 0 : -1}
      onClick={onPick}
      onFocus={onOver}
    >
      {words}
    </button>
  );
}
