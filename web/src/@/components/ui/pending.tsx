import { cn } from "@/lib/utils";

/**
 * A figure that has not loaded yet, and a figure the source never supplied.
 * They look different on purpose: `Pending` is a grey block that will be
 * replaced, `NotAvailable` is the final answer, "n/a", with its reason.
 * Never stand either in with 0, a dash or a made-up value.
 */

function toCss(value: number | string | undefined): string | undefined {
  if (value === undefined) return undefined;
  return typeof value === "number" ? `${value}px` : value;
}

export interface PendingProps {
  /** The width of what is loading: px as a number, or any CSS length ("7ch", "100%"). Default 7ch. */
  width?: number | string;
  /** The height of what is loading. Default 0.9em, a line of figures. */
  height?: number | string;
  /** Name it for a screen reader ("Loading short interest"). Without one it is decorative. */
  label?: string;
  className?: string;
}

/** A grey placeholder the size of the thing that has not loaded. Decorative unless `label` is given. */
export function Pending({ width, height, label, className }: PendingProps) {
  const size = { width: toCss(width), height: toCss(height) };
  return (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      data-pending=""
      className={cn(
        "inline-block h-[0.9em] w-[7ch] max-w-full animate-pulse rounded-sm bg-muted align-middle motion-reduce:animate-none",
        className,
      )}
      style={size.width !== undefined || size.height !== undefined ? size : undefined}
    />
  );
}

export interface NotAvailableProps {
  /** Why there is no figure. Shown on hover and read by a screen reader. Default "No comparable figure". */
  reason?: string;
  className?: string;
}

/** "n/a" with its reason: an <abbr> with a dotted underline and a title, readable by a screen reader. */
export function NotAvailable({ reason, className }: NotAvailableProps) {
  const trimmed = reason?.trim();
  const why = trimmed ? trimmed : "No comparable figure";
  return (
    <abbr
      title={why}
      data-not-available=""
      className={cn(
        "cursor-help whitespace-nowrap border-b border-dotted border-border-strong font-mono text-xs font-medium text-muted-foreground no-underline",
        className,
      )}
    >
      <span>n/a</span>
      <span className="sr-only">, {why}</span>
    </abbr>
  );
}
