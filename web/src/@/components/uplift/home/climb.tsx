"use client";

import { useEffect, useState } from "react";
import { ordinal } from "~/@/lib/uplift/home-day";
import { cx } from "../format";
import { StockLogo } from "../stock-logo";

/** More beads than this run into each other. */
const MOST_BEADS = 40;
const STEPS = 48;

/** How far up the climb is at `t` along it: gentle at both ends, as the drawing has it. */
const rise = (t: number) => t * t * (3 - 2 * t) * 0.55 + t * 0.45;

/**
 * The way a company went from its place in one report to its place in the next, with a bead for
 * each company it passed or fell below. Drawn in shares of its box, so it needs no measuring.
 */
export function Climb({
  from,
  to,
  passed,
  up,
  label,
}: {
  from: number;
  to: number;
  passed: string[];
  /** Whether its short position rose. */
  up: boolean;
  label: string;
}) {
  const [at, setAt] = useState(-1);
  // A finger that lifts has left the bead. What it asked for stays until it presses elsewhere.
  useEffect(() => {
    if (at < 0) return;
    const away = (event: Event) => {
      if (!(event.target as Element).closest(".sh-climb-bead")) setAt(-1);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [at]);
  const height = (t: number) => (up ? 1 - rise(t) : rise(t)) * 100;
  const path = Array.from({ length: STEPS + 1 }, (_, i) => {
    const t = i / STEPS;
    return `${i ? "L" : "M"}${(t * 100).toFixed(2)} ${height(t).toFixed(2)}`;
  }).join("");
  const beads = passed.length <= MOST_BEADS ? passed : [];
  const met = beads[at];
  const along = (index: number) => (index + 0.5) / beads.length;
  return (
    <div
      className={cx("sh-climb", up ? "is-up" : "is-down")}
      role="img"
      aria-label={label}
      onPointerLeave={(event) => event.pointerType !== "touch" && setAt(-1)}
    >
      <div className="sh-climb-draw">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <path className="sh-climb-halo" d={path} />
          <path className="sh-climb-line" d={path} />
        </svg>
        {beads.map((code, index) => (
          <span
            key={code}
            className={cx("sh-climb-bead", at === index && "is-on")}
            style={{ left: `${along(index) * 100}%`, top: `${height(along(index))}%` }}
            onPointerEnter={() => setAt(index)}
            onPointerDown={() => setAt(index)}
          />
        ))}
      </div>
      <span className="sh-climb-start" style={{ top: `${height(0)}%` }}>
        {from !== to && <b className="sh-num">{ordinal(from)}</b>}
      </span>
      <span className="sh-climb-end" style={{ top: `${height(1)}%` }}>
        <b className="sh-num">{from === to ? `Still ${ordinal(to)}` : ordinal(to)}</b>
      </span>
      {met && (
        <span
          className="sh-climb-say"
          style={{
            left: `clamp(64px, ${along(at) * 100}%, calc(100% - 64px))`,
            top: `${height(along(at))}%`,
          }}
        >
          <StockLogo key={met} code={met} size={26} />
          {up ? `Passed ${met}` : `Fell below ${met}`}
        </span>
      )}
    </div>
  );
}
