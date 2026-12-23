"use client";

import * as React from "react";
import * as ToggleGroupPrimitive from "@radix-ui/react-toggle-group";
import { type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";
import { toggleVariants } from "@/components/ui/toggle";

const ToggleGroupContext = React.createContext<
  VariantProps<typeof toggleVariants>
>({
  size: "default",
  variant: "default",
});

const ToggleGroup = React.forwardRef<
  React.ElementRef<typeof ToggleGroupPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof ToggleGroupPrimitive.Root> &
    VariantProps<typeof toggleVariants>
>(({ className, variant, size, children, ...props }, ref) => (
  <ToggleGroupPrimitive.Root
    ref={ref}
    className={cn(
      "flex items-center justify-center gap-[var(--tg-gap,0.25rem)]",
      // The UI uplift (`<html data-ui="uplift">`): the toggles sit on one
      // sunken track, drawn like the range picker (DESIGN.md, `.sh-range`).
      // `[&.flex]` leaves a caller's own display alone.
      "uplift:rounded-md uplift:border uplift:border-border uplift:bg-sunken uplift:p-[3px] uplift:[&.flex]:inline-flex",
      className,
    )}
    {...props}
  >
    <ToggleGroupContext.Provider value={{ variant, size }}>
      {children}
    </ToggleGroupContext.Provider>
  </ToggleGroupPrimitive.Root>
));

ToggleGroup.displayName = ToggleGroupPrimitive.Root.displayName;

/**
 * Item geometry inside a group, by the group's size. Under the UI uplift the
 * items sit 8px shorter than a lone toggle so the track with its padding is
 * the toggle's height; the fallbacks are a lone toggle's values, so without
 * the attribute nothing changes and a caller's `h-7` still wins.
 */
const groupItemSize = {
  default: "h-[var(--tg-item-h,2.5rem)]",
  sm: "h-[var(--tg-item-h-sm,2.25rem)] px-[var(--tg-item-px-sm,0.625rem)]",
  lg: "h-[var(--tg-item-h-lg,2.75rem)]",
} as const;

const ToggleGroupItem = React.forwardRef<
  React.ElementRef<typeof ToggleGroupPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof ToggleGroupPrimitive.Item> &
    VariantProps<typeof toggleVariants>
>(({ className, children, variant, size, ...props }, ref) => {
  const context = React.useContext(ToggleGroupContext);
  const resolvedSize = context.size ?? size ?? "default";

  return (
    <ToggleGroupPrimitive.Item
      ref={ref}
      className={cn(
        toggleVariants({
          variant: context.variant ?? variant,
          size: context.size ?? size,
        }),
        "rounded-[var(--tg-item-r,calc(0.375rem-2px))]",
        groupItemSize[resolvedSize],
        className,
      )}
      {...props}
    >
      {children}
    </ToggleGroupPrimitive.Item>
  );
});

ToggleGroupItem.displayName = ToggleGroupPrimitive.Item.displayName;

export { ToggleGroup, ToggleGroupItem };
