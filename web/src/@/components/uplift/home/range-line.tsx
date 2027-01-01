"use client";

import { memo, useEffect, useLayoutEffect, useRef } from "react";
import { heightsAt, linePath, type LineShape } from "~/@/lib/uplift/home-lines";
import { cx, fixed } from "../format";

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const BEND_MS = 560;
/** Each row starts a little after the one above it. */
const STAGGER_MS = 14;

export const lessMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A company's line with its high and its low: a ring where each happened, and both values in one
 * column at the right, the high over the low.
 */
export const RangeLine = memo(function RangeLine({
  shape,
  values,
  place,
}: {
  shape: LineShape;
  values: readonly number[];
  /** Its place in the list, for when it starts to bend. */
  place: number;
}) {
  const { xs, ys, high, low } = shape;
  const move = values.at(-1)! - values[0]!;
  const tone = Math.abs(move) < 0.005 ? "is-flat" : move > 0 ? "is-up" : "is-down";
  const box = useRef<HTMLSpanElement>(null);
  const drawn = useRef<Pick<LineShape, "xs" | "ys">>(shape);

  // A new period, or a new scale: the line bends into its new shape, and never blinks.
  useBrowserLayoutEffect(() => {
    const from = drawn.current;
    drawn.current = shape;
    if (from === shape || !box.current || lessMotion()) return;
    const path = box.current.querySelector("path");
    const marks = [...box.current.querySelectorAll<HTMLElement>("[data-point]")];
    const start = heightsAt(from, xs);
    let frame = 0;
    let began: number | null = null;
    const draw = (share: number) => {
      const eased = 1 - (1 - share) ** 3;
      const now = ys.map((y, i) => Math.round((start[i]! + (y - start[i]!) * eased) * 10) / 10);
      drawn.current = share < 1 ? { xs, ys: now } : shape;
      path?.setAttribute("d", linePath(xs, now));
      for (const mark of marks) mark.style.top = `${now[Number(mark.dataset.point)]}%`;
    };
    const step = (time: number) => {
      began ??= time + Math.min(place, 12) * STAGGER_MS;
      const share = Math.max(0, Math.min(1, (time - began) / BEND_MS));
      draw(share);
      if (share < 1) frame = requestAnimationFrame(step);
    };
    draw(0);
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
    // `place` only sets when it starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape]);

  return (
    <span ref={box} className={cx("sh-rl", tone)} aria-hidden>
      <span className="sh-rl-plot">
        <span
          className="sh-rl-draw"
          onAnimationEnd={(event) => {
            event.currentTarget.dataset.drawn = "";
          }}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            <path d={linePath(xs, ys)} />
          </svg>
          {[high, low].map((point, index) => (
            <span
              key={index}
              data-point={point}
              className="sh-rl-ring"
              style={{ left: `${xs[point]}%`, top: `${ys[point]}%` }}
            />
          ))}
        </span>
      </span>
      <span className="sh-rl-value sh-num">{fixed(values[high], 2)}%</span>
      <span className="sh-rl-value is-low sh-num">{fixed(values[low], 2)}%</span>
    </span>
  );
});

/** Too few reports to draw a line. */
export function NoLine() {
  return (
    <span className="sh-rl is-empty" aria-hidden>
      <span className="sh-rl-plot">
        <span className="sh-rl-rail" />
      </span>
    </span>
  );
}
