import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "~/@/lib/utils"

/**
 * Today's look and the uplift's banner share this markup; the uplift is pure
 * CSS under `<html data-ui="uplift">` (src/styles/uplift/surfaces.css):
 *
 * - root colours, padding and the title/body type read component variables
 *   whose classic values are main's, so a caller's `bg-*`, `border-*`,
 *   `text-*` or `p-*` still wins in both looks;
 * - what the uplift adds and today's site never set (the raised fill, the top
 *   edge, the clipping, the body's muted ink) is a zero-specificity rule keyed
 *   on `sf-alert` / `sf-alert-body`;
 * - the 2px left rule (a `::before`) and the icon's place and tone are
 *   `uplift:` classes on parts a caller does not style.
 *
 * Tones: `default` and `destructive` are today's; `info`, `warn` and `coral`
 * were added with the uplift (in today's look they read as `default`).
 * The role is main's `alert` for `default`, `destructive` and `warn`, and
 * `status` for the two quiet tones; pass `role` to override.
 */
const tone =
  "bg-[hsl(var(--alert-bg,var(--background)))] text-foreground border-[hsl(var(--alert-line,var(--border)))]"

const alertVariants = cva(
  [
    "sf-alert relative w-full rounded-lg border py-4 px-[var(--alert-px,1rem)] [&>svg~*]:pl-7 [&>svg+div]:translate-y-[-3px] [&>svg]:absolute [&>svg]:left-4 [&>svg]:top-4 [&>svg]:text-foreground",
    // The uplift: a 2px rule on the left, the icon at 20px with the body indented past it.
    "uplift:before:absolute uplift:before:inset-y-0 uplift:before:left-0 uplift:before:w-0.5 uplift:before:content-['']",
    "uplift:[&>svg~*]:pl-8 uplift:[&>svg+div]:translate-y-0 uplift:[&>svg]:left-5 uplift:[&>svg]:size-5",
  ].join(" "),
  {
    variants: {
      variant: {
        default: `${tone} uplift:before:bg-info uplift:[&>svg]:text-info`,
        destructive:
          "border-[hsl(var(--alert-danger-line,var(--destructive)_/_0.5))] text-[hsl(var(--alert-danger-ink,var(--destructive)))] dark:border-[hsl(var(--alert-danger-line-dark,var(--destructive)))] [&>svg]:text-destructive uplift:before:bg-loss uplift:[&>svg]:text-loss",
        info: `${tone} uplift:before:bg-info uplift:[&>svg]:text-info`,
        warn: `${tone} uplift:before:bg-warn uplift:[&>svg]:text-warn`,
        coral: `${tone} uplift:border-transparent uplift:bg-primary-soft uplift:before:bg-primary uplift:[&>svg]:text-primary uplift:[&_.sf-alert-body]:text-foreground`,
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

const Alert = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof alertVariants>
>(({ className, variant, ...props }, ref) => (
  <div
    ref={ref}
    role={variant === "info" || variant === "coral" ? "status" : "alert"}
    className={cn(alertVariants({ variant }), className)}
    {...props}
  />
))
Alert.displayName = "Alert"

const AlertTitle = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, children, ...props }, ref) => (
  <h5
    ref={ref}
    className={cn(
      "mb-[var(--alert-title-mb,0.25rem)] text-[length:var(--alert-title-size,1em)] font-[number:var(--alert-title-weight,500)] leading-[var(--alert-title-leading,1)] tracking-[var(--alert-title-tracking,-0.025em)]",
      className
    )}
    {...props}
  >
    {children}
  </h5>
))
AlertTitle.displayName = "AlertTitle"

const AlertDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "sf-alert-body text-[length:var(--alert-body-size,0.875rem)] leading-[var(--alert-body-leading,1.25rem)] [&_p]:leading-relaxed",
      className
    )}
    {...props}
  />
))
AlertDescription.displayName = "AlertDescription"

export { Alert, AlertTitle, AlertDescription }
