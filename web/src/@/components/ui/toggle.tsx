"use client"

import * as React from "react"
import * as TogglePrimitive from "@radix-ui/react-toggle"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

/**
 * A pressable on/off button.
 *
 * Under the UI uplift (`<html data-ui="uplift">`) it is neutral: muted ink at
 * rest, the page's ink under the pointer, and when on it is raised the way a
 * selected range option is (DESIGN.md, `.sh-range-opt.is-active`): a card
 * fill on a hairline. Gap, heights, fills and inks read variables from
 * src/styles/uplift/controls.css whose fallbacks are today's values, so a
 * caller's own class wins in both looks.
 */
const toggleClasses = cva(
  "inline-flex items-center justify-center gap-[var(--toggle-gap,normal)] rounded-md text-sm font-medium text-[color:var(--toggle-ink,inherit)] ring-offset-background transition-colors hover:bg-[color:var(--toggle-hover-bg,hsl(var(--muted)))] hover:text-[color:var(--toggle-hover-ink,hsl(var(--muted-foreground)))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-[color:var(--toggle-on-bg,hsl(var(--accent)))] data-[state=on]:text-[color:var(--toggle-on-ink,hsl(var(--accent-foreground)))] uplift:transition-[color,background-color,box-shadow] uplift:duration-fast uplift:ease-out uplift:focus-visible:ring-offset-background uplift:data-[state=on]:shadow-[0_0_0_1px_hsl(var(--border))] [:where([data-ui=uplift]_&>svg)]:size-4 [:where([data-ui=uplift]_&>svg)]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        outline:
          "border border-input bg-transparent hover:bg-[color:var(--toggle-outline-hover-bg,hsl(var(--accent)))] hover:text-[color:var(--toggle-outline-hover-ink,hsl(var(--accent-foreground)))] uplift:hover:border-border-strong uplift:data-[state=on]:border-border-strong",
      },
      size: {
        default: "h-10 px-3",
        sm: "h-[var(--toggle-h-sm,2.25rem)] px-2.5",
        lg: "h-[var(--toggle-h-lg,2.75rem)] px-5",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/**
 * The toggle's classes, merged with tailwind-merge like buttonVariants: a raw
 * call (`className={toggleVariants(...)}` on another element) gets what the component
 * gets, rather than having stylesheet order decide its variable classes.
 */
const toggleVariants = (...args: Parameters<typeof toggleClasses>) =>
  cn(toggleClasses(...args))

const Toggle = React.forwardRef<
  React.ElementRef<typeof TogglePrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof TogglePrimitive.Root> &
    VariantProps<typeof toggleVariants>
>(({ className, variant, size, ...props }, ref) => (
  <TogglePrimitive.Root
    ref={ref}
    className={cn(toggleVariants({ variant, size, className }))}
    {...props}
  />
))

Toggle.displayName = TogglePrimitive.Root.displayName

export { Toggle, toggleVariants }
