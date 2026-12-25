/** A colour for a place on the scale, from 0 (lowest) to 1 (highest). */
export type ColorRamp = (t: number) => string;

const STEPS = ["--tm-flat", "--tm-loss-1", "--tm-loss-2", "--tm-loss-3"] as const;

/**
 * The uplift's neutral-to-red ramp, the one the shorts map uses, as CSS: the tokens change with
 * the theme, so the map does too without drawing again.
 */
export function upliftRamp(t: number): string {
  const at = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0)) * (STEPS.length - 1);
  const step = Math.min(STEPS.length - 2, Math.floor(at));
  const share = Math.round((at - step) * 100);
  return `color-mix(in oklab, var(${STEPS[step + 1]}) ${share}%, var(${STEPS[step]}))`;
}

/** Around zero: blue below, neutral at it, red above. */
export function upliftDivergingRamp(t: number): string {
  const side = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0.5)) * 2 - 1;
  const share = Math.round(Math.abs(side) * 100);
  return `color-mix(in oklab, var(${side < 0 ? "--chart-2" : "--tm-loss-3"}) ${share}%, var(--tm-flat))`;
}
