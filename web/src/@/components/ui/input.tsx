import * as React from "react";

import { cn } from "~/@/lib/utils";

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

/**
 * "The focus ring is the glow" (DESIGN.md §5 Inputs), made literal: the 2px
 * theme-split `--ring` still carries the WCAG 1.4.11 / 2.4.11 contrast, and
 * `amber-glow` adds the bloom behind it. Flat at every other moment — the
 * heavier `--input` boundary is what identifies the field at rest.
 */

/**
 * The layer the UI uplift (`<html data-ui="uplift">`) adds to every text
 * field, shared by `Input`, `Textarea` and the select trigger so the three
 * stay one family (DESIGN.md, `.sh-input`): a sunken well, the page's ink, an
 * edge that darkens under the pointer and turns to the destructive ink on
 * `aria-invalid="true"`. The fill and ink read variables from
 * src/styles/uplift/controls.css whose fallbacks are today's values (the page
 * background, inherited ink), so without the attribute nothing changes and a
 * caller's own `bg-*` or `text-*` still wins in both looks.
 */
export const controlClasses =
  "bg-[color:var(--control-bg,hsl(var(--background)))] text-[color:var(--control-ink,inherit)] uplift:transition-[border-color,box-shadow] uplift:duration-fast uplift:ease-out uplift:hover:border-border-strong uplift:disabled:hover:border-input uplift:aria-[invalid=true]:border-destructive";

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm ring-offset-background transition-shadow duration-200 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:shadow-amber-glow disabled:cursor-not-allowed disabled:opacity-50",
          controlClasses,
          className,
        )}
        ref={ref}
        {...props}
      />
    );
  },
);
Input.displayName = "Input";

export { Input };
