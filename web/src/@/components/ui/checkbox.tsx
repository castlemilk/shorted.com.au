"use client";

import * as React from "react";
import * as CheckboxPrimitives from "@radix-ui/react-checkbox";
import { Check } from "lucide-react";

import { cn } from "~/@/lib/utils";

const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitives.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitives.Root>
>(({ className, ...props }, ref) => (
  <CheckboxPrimitives.Root
    className={cn(
      "peer h-4 w-4 shrink-0 rounded-sm border border-[color:var(--check-edge,hsl(var(--primary)))] bg-[color:var(--check-bg,transparent)] shadow focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground",
      // The UI uplift (`<html data-ui="uplift">`): a sunken box on the control
      // edge that fills coral when checked, a 24px hit area, the 2px ring.
      "uplift:hit-target uplift:shadow-none uplift:transition-colors uplift:duration-fast uplift:ease-out uplift:hover:border-border-strong uplift:focus-visible:ring-2 uplift:focus-visible:ring-offset-2 uplift:focus-visible:ring-offset-background uplift:aria-[invalid=true]:border-destructive uplift:data-[state=checked]:border-primary uplift:data-[state=indeterminate]:border-primary uplift:data-[state=indeterminate]:bg-primary uplift:data-[state=indeterminate]:text-primary-foreground",
      className,
    )}
    {...props}
    ref={ref}
  >
    <CheckboxPrimitives.Indicator
      className={cn("flex items-center justify-center text-current")}
    >
      <Check className="h-4 w-4 uplift:h-3.5 uplift:w-3.5 uplift:[stroke-width:3]" />
    </CheckboxPrimitives.Indicator>
  </CheckboxPrimitives.Root>
));
Checkbox.displayName = CheckboxPrimitives.Root.displayName;

export { Checkbox };
