import * as React from "react"
import { Slot } from "@radix-ui/react-slot"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "~/@/lib/utils"

/**
 * Amber light as a response to state (DESIGN.md §4 Elevation).
 *
 * Base: focus-visible gets the `amber-glow` ring-plus-bloom on top of the
 * theme-split `--ring` (Burnt Amber on paper, Phosphor Amber on CRT black).
 * Tailwind composes ring and shadow into the same `box-shadow` stack, so the
 * 2px ring keeps its WCAG 2.4.11 job and the 30px bloom sits behind it. Focus
 * is singular by definition, so this can never stack into a second bloom.
 *
 * `default` (the Burnt Amber fill) is the only variant that lights on HOVER:
 * `amber-sm` is the vocabulary's "subtle hover lift on compact controls", and
 * it reads as the button's own amber warming under the pointer. Secondary is
 * avocado and outline/ghost are chrome — an amber halo on either would be
 * decoration, and decoration is prohibited.
 *
 * The transition list carries `box-shadow` so the glow arrives rather than
 * snapping; `prefers-reduced-motion` collapses it globally in globals.css.
 *
 * The UI uplift (`<html data-ui="uplift">`, see docs/feature/ui-uplift) draws
 * the design's `.sh-btn` instead: sm 32 / default 40 / lg 48, a coral fill with
 * a highlight, the outline on a card with an edge that darkens under the
 * pointer, destructive outlined, a 1px press and child icons that size
 * themselves. Everything a caller may override (height, padding, radius, font,
 * fill, ink) reads a variable from src/styles/uplift/controls.css whose
 * fallback is today's value, so a caller's own class still wins in both looks.
 * What today's button never set (gap, edge width and colour) is set only in
 * the uplift, at zero specificity (`[:where([data-ui=uplift]_&)]:`), so any
 * class beats it there and nothing sets it here: an `asChild` child's own
 * `gap-2`, which reaches the element without tailwind-merge, keeps today's
 * result. `buttonVariants()` returns merged classes, so a raw call on a link
 * reads exactly as a `<Button>` does. An `asChild` caller that changes the size
 * puts the class on the Button (`<Button asChild className="h-8">`), where it
 * is merged, not on the child. The highlight applies only while no plain
 * `shadow-*` class is on the element (`:not([class*=' shadow-'])`), so a
 * caller's `shadow-lg` keeps its shadow. Icon sizing sits in a zero-specificity
 * `:where()`, so an icon's own `h-3 w-3` keeps it. The
 * primary names its own hover edge (`uplift:hover:border-transparent`) so
 * globals.css's "a hover glow becomes a hover edge" rule leaves the coral fill
 * alone. The rest is `uplift:` variants. Without the attribute every computed
 * value is the one above.
 */
const buttonClasses = cva(
  "inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-[color,background-color,border-color,box-shadow] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:shadow-amber-glow disabled:pointer-events-none disabled:opacity-50 uplift:transition-[color,background-color,border-color,box-shadow,transform] uplift:duration-fast uplift:ease-out uplift:active:translate-y-px uplift:disabled:opacity-45 [:where([data-ui=uplift]_&)]:gap-[var(--btn-gap)] [:where([data-ui=uplift]_&)]:border-[length:var(--btn-bw)] [:where([data-ui=uplift]_&)]:border-[color:var(--btn-edge)] [:where([data-ui=uplift]_&>svg)]:pointer-events-none [:where([data-ui=uplift]_&>svg)]:shrink-0",
  {
    variants: {
      variant: {
        default:
          "bg-primary font-[number:var(--btn-primary-weight,500)] text-primary-foreground uplift:[&:not([class*='_shadow-'])]:shadow-highlight hover:bg-primary/90 hover:shadow-amber-sm uplift:hover:border-transparent",
        destructive:
          "border-[color:var(--btn-danger-edge,hsl(var(--border)))] bg-[color:var(--btn-danger-bg,hsl(var(--destructive)))] text-[color:var(--btn-danger-ink,hsl(var(--destructive-foreground)))] hover:bg-[color:var(--btn-danger-hover-bg,hsl(var(--destructive)/0.9))]",
        outline:
          "border border-[color:var(--btn-outline-edge,hsl(var(--input)))] bg-[color:var(--btn-outline-bg,hsl(var(--background)))] text-[color:var(--btn-outline-ink,inherit)] uplift:[&:not([class*='_shadow-'])]:shadow-highlight hover:bg-[color:var(--btn-outline-hover-bg,hsl(var(--accent)))] hover:text-[color:var(--btn-outline-hover-ink,hsl(var(--accent-foreground)))] uplift:hover:border-border-strong",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary underline-offset-4 hover:underline uplift:active:translate-y-0",
      },
      size: {
        default:
          "h-10 px-4 py-2 [:where([data-ui=uplift]_&>svg)]:size-[18px]",
        sm: "h-[var(--btn-h-sm,2.25rem)] rounded-[var(--btn-r-sm,calc(0.375rem-2px))] px-3 text-[length:var(--btn-fs-sm,0.875rem)] leading-[var(--btn-lh-sm,1.25rem)] [:where([data-ui=uplift]_&>svg)]:size-4",
        lg: "h-[var(--btn-h-lg,2.75rem)] rounded-md px-[var(--btn-px-lg,2rem)] text-[length:var(--btn-fs-lg,0.875rem)] leading-[var(--btn-lh-lg,1.25rem)] [:where([data-ui=uplift]_&>svg)]:size-[18px]",
        icon: "h-10 w-10 [:where([data-ui=uplift]_&>svg)]:size-[18px]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

/**
 * The button's classes for a variant and size, merged with tailwind-merge so a
 * later class (a size's font size, a caller's `className`) replaces the
 * earlier one it conflicts with. A raw call (`className={buttonVariants()}` on
 * a link) therefore gets what `<Button>` gets; unmerged, the two would be
 * decided by stylesheet order instead.
 */
const buttonVariants = (...args: Parameters<typeof buttonClasses>) =>
  cn(buttonClasses(...args))

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button"
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button, buttonVariants }
