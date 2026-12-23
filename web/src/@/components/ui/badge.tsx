import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "~/@/lib/utils"

/**
 * A small label.
 *
 * Under the UI uplift (`<html data-ui="uplift">`) it is the design's
 * `.sh-badge`: a 22px pill with 12px medium text. The geometry and the variant
 * colours read variables from src/styles/uplift/controls.css whose fallbacks
 * are today's values, so a caller's own class wins in both looks.
 *
 * `tone` is the design's colour set, used by the uplift's own components only.
 * It wins over `variant` when given:
 *
 * - `neutral`: a sunken pill on a hairline, muted ink.
 * - `coral`: the brand tint with coral ink.
 * - `info`, `gain`, `loss`, `warn`: the meaning carried by a dot and a tinted
 *   edge, with the text in the page's ink. Coloured 12px text on a tint of
 *   the same colour misses 4.5:1 in one theme or the other (gain in light,
 *   loss in dark), so the words stay ink and the colour stays a mark.
 *
 * Gain and loss mean direction only (green down for short interest, green up
 * for price): never use them for a category.
 */
const badgeClasses = cva(
  "inline-flex min-h-[var(--badge-min-h,auto)] items-center gap-[var(--badge-gap,normal)] rounded-[var(--badge-r,calc(0.375rem-2px))] border px-[var(--badge-px,0.625rem)] py-0.5 text-xs font-[number:var(--badge-weight,600)] transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 uplift:duration-fast uplift:ease-out [:where([data-ui=uplift]_&>svg)]:size-3.5 [:where([data-ui=uplift]_&>svg)]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-primary font-semibold text-primary-foreground shadow uplift:shadow-none hover:bg-[color:var(--badge-fill-hover,hsl(var(--primary)/0.8))]",
        secondary:
          "border-[color:var(--badge-quiet-edge,transparent)] bg-[color:var(--badge-quiet-bg,hsl(var(--secondary)))] text-[color:var(--badge-quiet-ink,hsl(var(--secondary-foreground)))] hover:bg-[color:var(--badge-quiet-hover,hsl(var(--secondary)/0.8))]",
        destructive:
          "border-[color:var(--badge-danger-edge,transparent)] bg-[color:var(--badge-danger-bg,hsl(var(--destructive)))] text-[color:var(--badge-danger-ink,hsl(var(--destructive-foreground)))] shadow uplift:shadow-none hover:bg-[color:var(--badge-danger-hover,hsl(var(--destructive)/0.8))]",
        outline:
          "border-[color:var(--badge-outline-edge,hsl(var(--border)))] text-foreground",
      },
      tone: {
        neutral: "border-border bg-sunken text-muted-foreground",
        coral: "border-transparent bg-primary-soft text-primary",
        info: "border-info/40 bg-info/10 text-foreground before:size-1.5 before:shrink-0 before:rounded-full before:bg-info before:content-['']",
        gain: "border-gain/40 bg-gain/10 text-foreground before:size-1.5 before:shrink-0 before:rounded-full before:bg-gain before:content-['']",
        loss: "border-loss/40 bg-loss/10 text-foreground before:size-1.5 before:shrink-0 before:rounded-full before:bg-loss before:content-['']",
        warn: "border-warn/40 bg-warn/10 text-foreground before:size-1.5 before:shrink-0 before:rounded-full before:bg-warn before:content-['']",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

/**
 * The badge's classes, merged with tailwind-merge like buttonVariants: a raw
 * call (`className={badgeVariants(...)}` on another element) gets what the component
 * gets, rather than having stylesheet order decide its variable classes.
 */
const badgeVariants = (...args: Parameters<typeof badgeClasses>) => cn(badgeClasses(...args))

/** The design's badge tones. */
export type BadgeTone = NonNullable<VariantProps<typeof badgeVariants>["tone"]>

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, tone, ...props }: BadgeProps) {
  return (
    <div
      className={cn(badgeVariants(tone ? { tone, variant: null } : { variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
