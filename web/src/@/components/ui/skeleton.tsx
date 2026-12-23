import { cn } from "~/@/lib/utils"

/**
 * A grey block the size of what has not loaded yet. Today's look pulses; under
 * the UI uplift (`<html data-ui="uplift">`) a soft light sweeps across the
 * muted fill instead. `animate-pulse` stays on the element in both looks:
 * tests and page guards find a skeleton by it, and under
 * `prefers-reduced-motion: reduce` globals.css turns it into a slow opacity
 * breath.
 */
function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-md bg-muted",
        "uplift:bg-gradient-to-r uplift:from-muted uplift:via-border uplift:to-muted uplift:bg-[length:200%_100%]",
        "uplift:[animation-duration:1.6s] uplift:[animation-name:pending-sweep] uplift:[animation-timing-function:var(--ease-out)]",
        className
      )}
      {...props}
    />
  )
}

export { Skeleton }
