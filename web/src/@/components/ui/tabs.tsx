"use client";

import * as React from "react";
import * as TabsPrimitive from "@radix-ui/react-tabs";

import { cn } from "~/@/lib/utils";

const Tabs = TabsPrimitive.Root;

/*
 * Under the UI uplift (`<html data-ui="uplift">`) these are the design's text
 * tabs (`.sh-tabs` / `.sh-tab`): a row on a hairline, the active tab marked by
 * a 2px underline in the page's ink, never a fill. The row scrolls sideways
 * when it runs out of room, so the hairline is an inset shadow the underline
 * paints over and the focus ring is inset. Everything a caller overrides
 * (height, padding, gap, radius, fill, edge, margin) reads a variable from
 * src/styles/uplift/controls.css whose fallback is today's value, so a
 * caller's own class wins in both looks. `[&.inline-flex]` and the like leave
 * a caller's own display and alignment alone.
 */

const TabsList = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    className={cn(
      "inline-flex h-[var(--tabs-list-h,2.25rem)] items-center justify-center gap-[var(--tabs-list-gap,normal)] rounded-[var(--tabs-list-r,0.375rem)] bg-[color:var(--tabs-list-bg,hsl(var(--muted)))] p-[var(--tabs-list-p,0.25rem)] text-muted-foreground",
      "uplift:overflow-x-auto uplift:shadow-[inset_0_-1px_0_hsl(var(--border))] uplift:[scrollbar-width:none] uplift:[&::-webkit-scrollbar]:hidden uplift:[&.inline-flex]:flex uplift:[&.items-center]:items-end uplift:[&.justify-center]:justify-start",
      className
    )}
    {...props}
  />
));
TabsList.displayName = TabsPrimitive.List.displayName;

const TabsTrigger = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      "inline-flex min-h-[var(--tab-min-h,auto)] items-center justify-center gap-[var(--tab-gap,normal)] whitespace-nowrap rounded-[var(--tab-r,calc(0.375rem-2px))] border-b-[length:var(--tab-bw,0px)] border-[color:var(--tab-edge,hsl(var(--border)))] px-[var(--tab-px,0.75rem)] py-[var(--tab-py,0.25rem)] text-sm font-medium ring-offset-background transition-[color,background-color,box-shadow] duration-200 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 data-[state=active]:border-[color:var(--tab-active-edge,hsl(var(--border)))] data-[state=active]:bg-[color:var(--tab-active-bg,hsl(var(--background)))] data-[state=active]:text-foreground data-[state=active]:shadow",
      "uplift:transition-[color,border-color] uplift:duration-fast uplift:hover:text-foreground uplift:focus-visible:ring-inset uplift:focus-visible:ring-offset-0 uplift:data-[state=active]:shadow-none [:where([data-ui=uplift]_&>svg)]:size-4 [:where([data-ui=uplift]_&>svg)]:shrink-0",
      className
    )}
    {...props}
  />
));
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

const TabsContent = React.forwardRef<
  React.ElementRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn(
      "mt-[var(--tabs-content-mt,0.5rem)] ring-offset-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
      className
    )}
    {...props}
  />
));
TabsContent.displayName = TabsPrimitive.Content.displayName;

export { Tabs, TabsList, TabsTrigger, TabsContent };