import * as React from "react";

import { cn } from "~/@/lib/utils";

/**
 * The Flat-By-Default Rule (DESIGN.md §4 Elevation).
 *
 * No drop shadow at rest. Depth here is tonal, not cast: in light mode the
 * card lifts TOWARD white (Paper Card #FDFDFC on Warm Paper #F9F8F5), in dark
 * mode it lifts two points off CRT black (#121212 on #0D0D0D), and the 1px
 * warm hairline border does the separating. This system has no grey
 * drop-shadow vocabulary — its only shadow is amber light, and that is a
 * RESPONSE to state (hover / focus / a data condition), never a property of
 * a surface. Call sites that are genuinely interactive add the response
 * themselves (`hover:shadow-amber-sm`); they do not get it for free.
 *
 * Under the UI uplift (`<html data-ui="uplift">`) the card takes the 16px
 * corner and the soft top edge a raised surface catches. The corner reads a
 * component variable and the edge is a zero-specificity rule keyed on
 * `sf-card` (src/styles/uplift/surfaces.css), so a caller's `rounded-*` or
 * `shadow-*` still wins in both looks. The root carries no padding: the parts
 * carry the 24px inset.
 */
const Card = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      "sf-card rounded-[var(--card-radius,var(--radius))] border bg-card text-card-foreground",
      className,
    )}
    {...props}
  />
));
Card.displayName = "Card";

const CardHeader = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex flex-col space-y-1.5 p-6", className)}
    {...props}
  />
));
CardHeader.displayName = "CardHeader";

/**
 * An h3. Size, line height and tracking read component variables (classic:
 * main's 24px, tight; uplift: the 18px card-title step in the display face),
 * so a caller's `text-lg` or `leading-tight` wins in both looks.
 */
const CardTitle = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, children, ...props }, ref) => (
  <h3
    ref={ref}
    className={cn(
      "sf-card-title text-[length:var(--card-title-size,1.5rem)] font-semibold leading-[var(--card-title-leading,1)] tracking-[var(--card-title-tracking,-0.025em)]",
      className,
    )}
    {...props}
  >
    {children}
  </h3>
));
CardTitle.displayName = "CardTitle";

const CardDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <p
    ref={ref}
    className={cn("sf-card-desc text-sm text-muted-foreground", className)}
    {...props}
  />
));
CardDescription.displayName = "CardDescription";

const CardContent = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div ref={ref} className={cn("p-6 pt-0", className)} {...props} />
));
CardContent.displayName = "CardContent";

const CardFooter = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn("flex items-center p-6 pt-0", className)}
    {...props}
  />
));
CardFooter.displayName = "CardFooter";

export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardDescription,
  CardContent,
};
