"use client"

import * as React from "react"
import * as SwitchPrimitives from "@radix-ui/react-switch"

import { cn } from "~/@/lib/utils"

const Switch = React.forwardRef<
  React.ElementRef<typeof SwitchPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof SwitchPrimitives.Root>
>(({ className, ...props }, ref) => (
  <SwitchPrimitives.Root
    className={cn(
      "peer inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-[length:var(--switch-bw,2px)] border-transparent shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=unchecked]:bg-muted",
      // The UI uplift (`<html data-ui="uplift">`): a sunken track on the
      // control edge that fills coral when on, a 24px hit area.
      "uplift:hit-target uplift:shadow-none uplift:duration-fast uplift:ease-out uplift:data-[state=checked]:border-primary uplift:data-[state=unchecked]:border-input uplift:data-[state=unchecked]:bg-sunken",
      className
    )}
    {...props}
    ref={ref}
  >
    <SwitchPrimitives.Thumb
      className={cn(
        "pointer-events-none block h-4 w-4 rounded-full bg-background shadow-lg ring-0 transition-transform data-[state=checked]:translate-x-4 data-[state=unchecked]:translate-x-0",
        "uplift:size-3.5 uplift:shadow-highlight uplift:duration-fast uplift:ease-out uplift:data-[state=checked]:translate-x-[18px] uplift:data-[state=checked]:bg-primary-foreground uplift:data-[state=unchecked]:translate-x-0.5 uplift:data-[state=unchecked]:bg-muted-foreground"
      )}
    />
  </SwitchPrimitives.Root>
))
Switch.displayName = SwitchPrimitives.Root.displayName

export { Switch }