"use client";

import { memo, useEffect, useLayoutEffect, useRef } from "react";
import {
  groundUnder,
  heightsAt,
  landStrength,
  linePath,
  type LineShape,
} from "~/@/lib/uplift/home-lines";
import { HOME_PICTURES, type HomePicture } from "~/@/lib/uplift/home-pictures";
import { cx, fixed } from "../format";

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;
const BEND_MS = 560;
/** Each row starts a little after the one above it. */
const STAGGER_MS = 14;

export const lessMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A company's line with its high and its low: two rails across, a ring where each happened, and
 * both values at the right. Its industry's landscape lies under it, grey until the row is touched.
 * The line takes the ink; only the last point carries red or green.
 */
export const RangeLine = memo(function RangeLine({
  shape,
  values,
  picture,
  place,
}: {
  shape: LineShape;
  values: readonly number[];
  picture: HomePicture | null;
  /** Its place in the list, for when it starts to bend. */
  place: number;
}) {
  const { xs, ys, top, bottom, high, low } = shape;
  const last = xs.length - 1;
  const move = values[last]! - values[0]!;
  const tone = Math.abs(move) < 0.005 ? "is-flat" : move > 0 ? "is-up" : "is-down";
  const box = useRef<HTMLSpanElement>(null);
  const drawn = useRef<Pick<LineShape, "xs" | "ys">>(shape);

  // A new period, or a new scale: the line bends into its new shape, and never blinks.
  useBrowserLayoutEffect(() => {
    const from = drawn.current;
    drawn.current = shape;
    if (from === shape || !box.current || lessMotion()) return;
    const path = box.current.querySelector("path");
    const ground = box.current.querySelector<HTMLElement>("[data-ground]");
    const marks = [...box.current.querySelectorAll<HTMLElement>("[data-point]")];
    const start = heightsAt(from, xs);
    let frame = 0;
    let began: number | null = null;
    const draw = (share: number) => {
      const eased = 1 - (1 - share) ** 3;
      const now = ys.map((y, i) => Math.round((start[i]! + (y - start[i]!) * eased) * 10) / 10);
      drawn.current = share < 1 ? { xs, ys: now } : shape;
      path?.setAttribute("d", linePath(xs, now));
      if (ground) ground.style.clipPath = groundUnder(xs, now, Math.max(bottom, ...now));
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

  const strip = picture ? HOME_PICTURES.indexOf(picture) / (HOME_PICTURES.length - 1) : 0;
  return (
    <span ref={box} className="sh-rl" aria-hidden>
      <span className="sh-rl-plot">
        {[top, bottom].map((y, index) => (
          <span key={index} className="sh-rl-rail" style={{ top: `${y}%` }} />
        ))}
        <span
          className="sh-rl-draw"
          onAnimationEnd={(event) => {
            event.currentTarget.dataset.drawn = "";
          }}
        >
          <span
            data-ground
            className={cx("sh-rl-ground", !picture && "is-plain")}
            style={{ clipPath: groundUnder(xs, ys, bottom), opacity: picture ? landStrength(shape) : 1 }}
          >
            {picture && (
              <span className="sh-rl-land" style={{ top: `${top}%`, height: `${bottom - top}%` }}>
                <Strip at={strip} />
              </span>
            )}
          </span>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            <path d={linePath(xs, ys)} />
          </svg>
          {[high, low].map((point, index) =>
            point === last ? null : (
              <span
                key={index}
                data-point={point}
                className="sh-rl-ring"
                style={{ left: `${xs[point]}%`, top: `${ys[point]}%` }}
              />
            ),
          )}
        </span>
        <span
          data-point={last}
          className={cx("sh-rl-now", tone)}
          style={{ left: "100%", top: `${ys[last]}%` }}
        />
      </span>
      {[high, low].map((point, index) => (
        <span
          key={index}
          className="sh-rl-value sh-num"
          style={{ top: `${index ? bottom : top}%` }}
        >
          {point === last ? (index ? "Low" : "High") : `${fixed(values[point], 2)}%`}
        </span>
      ))}
    </span>
  );
});

/** One landscape of the strip, in grey and, once the list is touched, in coral. */
export function Strip({ at, lit }: { at: number; lit?: boolean }) {
  const style = { backgroundPositionY: `${Math.round(at * 10000) / 100}%` };
  return (
    <>
      {!lit && <i className="sh-strip is-grey" style={style} />}
      <i className="sh-strip is-lit" style={style} />
    </>
  );
}

/** Too few reports to draw a line. */
export function NoLine() {
  return (
    <span className="sh-rl is-empty" aria-hidden>
      <span className="sh-rl-plot">
        <span className="sh-rl-rail" style={{ top: "50%" }} />
      </span>
    </span>
  );
}
