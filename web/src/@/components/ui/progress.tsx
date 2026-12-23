"use client"

import * as React from "react"
import * as ProgressPrimitive from "@radix-ui/react-progress"

import { cn } from "@/lib/utils"

// Under the UI uplift (`<html data-ui="uplift">`) the track is thinner and
// muted and the bar has round ends. Height and track colour read component
// variables whose classic values are main's (src/styles/uplift/surfaces.css),
// so a caller's `h-*` or `bg-*` wins in both looks.
const Progress = React.forwardRef<
  React.ElementRef<typeof ProgressPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof ProgressPrimitive.Root>
>(({ className, value, ...props }, ref) => (
  <ProgressPrimitive.Root
    ref={ref}
    className={cn(
      "relative h-[var(--progress-h,1rem)] w-full overflow-hidden rounded-full bg-[hsl(var(--progress-track,var(--secondary)))]",
      className
    )}
    {...props}
  >
    <ProgressPrimitive.Indicator
      className="h-full w-full flex-1 bg-primary transition-transform duration-200 ease-out uplift:rounded-full uplift:duration-base"
      style={{ transform: `translateX(-${100 - (value ?? 0)}%)` }}
    />
  </ProgressPrimitive.Root>
))
Progress.displayName = ProgressPrimitive.Root.displayName

export { Progress }
