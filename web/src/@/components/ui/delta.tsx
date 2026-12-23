import { cn } from "@/lib/utils";
import { directionOf, formatSigned, type Direction } from "@/lib/format-figures";
import { NotAvailable } from "./pending";

/**
 * How a change is coloured. Green and red mean direction, and the two kinds of
 * figure read opposite ways:
 * - "short": short interest rising is the bad news (`loss`), falling is `gain`.
 * - "price": a price rising is `gain`, falling is `loss`.
 * - "none": no colour, for a change that is neither (a count, a share of a group).
 * A change that rounds to zero is flat and muted whatever the rule.
 */
export type DeltaColourBy = "short" | "price" | "none";

export interface DeltaProps {
  /** The change. null or undefined (or not a finite number) renders n/a with `reason`, never 0. */
  value: number | null | undefined;
  /** Written after the figure. Default " pp" (percentage points); pass "%" for a price change. */
  unit?: string;
  /** Decimals shown. The direction is decided from the figure at this rounding. Default 2. */
  decimals?: number;
  colourBy?: DeltaColourBy;
  /** The window the change is over, in muted text after it ("3M", "since 12 Nov"). */
  window?: string;
  /** Why there is no figure, when `value` is missing. */
  reason?: string;
  className?: string;
}

const GLYPH: Record<Direction, string> = { up: "\u25B2", down: "\u25BC", flat: "\u25AC" };
const SPOKEN: Record<Direction, string> = { up: "Up", down: "Down", flat: "Unchanged" };

/** The ink for a direction under a colour rule. Exported for callers that tint something else the same way. */
export function deltaToneClass(direction: Direction, colourBy: DeltaColourBy): string | undefined {
  if (direction === "flat") return "text-muted-foreground";
  if (colourBy === "none") return undefined;
  const bad = colourBy === "short" ? direction === "up" : direction === "down";
  return bad ? "text-loss" : "text-gain";
}

/** A signed change with a direction glyph, coloured by the direction rule. */
export function Delta({
  value,
  unit = " pp",
  decimals = 2,
  colourBy = "short",
  window,
  reason,
  className,
}: DeltaProps) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return <NotAvailable reason={reason} className={className} />;
  }
  const direction = directionOf(value, decimals);
  return (
    <span
      data-direction={direction}
      className={cn(
        "inline-flex items-baseline gap-1 whitespace-nowrap text-[13px] leading-[18px]",
        deltaToneClass(direction, colourBy),
        className,
      )}
    >
      <span aria-hidden="true" className="text-[0.7em]">
        {GLYPH[direction]}
      </span>
      <span className="sr-only">{SPOKEN[direction]} </span>
      <span className="font-mono tabular-nums tracking-[-0.01em]">
        {formatSigned(value, decimals)}
        {unit}
      </span>
      {window ? <span className="font-sans text-xs text-muted-foreground">{window}</span> : null}
    </span>
  );
}
