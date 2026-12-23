"use client"

import * as React from "react"
import * as LabelPrimitive from "@radix-ui/react-label"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

/**
 * A field's name. Under the UI uplift (`<html data-ui="uplift">`) it is the
 * design's `.sh-field-label`: 13px on an 18px line in the page's ink. Size,
 * line and ink read variables from src/styles/uplift/controls.css whose
 * fallbacks are today's `text-sm leading-none` and inherited colour, so a
 * caller's `text-xs` or `text-muted-foreground` still wins in both looks.
 */
const labelVariants = cva(
  "text-[length:var(--label-fs,0.875rem)] font-medium leading-[var(--label-lh,1)] text-[color:var(--label-ink,inherit)] peer-disabled:cursor-not-allowed peer-disabled:opacity-70"
)

const Label = React.forwardRef<
  React.ElementRef<typeof LabelPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof LabelPrimitive.Root> &
    VariantProps<typeof labelVariants>
>(({ className, ...props }, ref) => (
  <LabelPrimitive.Root
    ref={ref}
    className={cn(labelVariants(), className)}
    {...props}
  />
))
Label.displayName = LabelPrimitive.Root.displayName

export { Label }
