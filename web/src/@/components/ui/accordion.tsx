"use client"

import * as React from "react"
import * as AccordionPrimitive from "@radix-ui/react-accordion"
import { ChevronDown } from "lucide-react"

import { cn } from "@/lib/utils"

// Under the UI uplift (`<html data-ui="uplift">`) the trigger becomes a 56px
// semibold row that turns coral under the pointer, and the body a muted 15px
// column. The trigger's padding, size, weight and leading read component
// variables whose classic values are main's (src/styles/uplift/surfaces.css).
const Accordion = AccordionPrimitive.Root

const AccordionItem = React.forwardRef<
  React.ElementRef<typeof AccordionPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof AccordionPrimitive.Item>
>(({ className, ...props }, ref) => (
  <AccordionPrimitive.Item
    ref={ref}
    className={cn("border-b", className)}
    {...props}
  />
))
AccordionItem.displayName = "AccordionItem"

const AccordionTrigger = React.forwardRef<
  React.ElementRef<typeof AccordionPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof AccordionPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
  <AccordionPrimitive.Header className="flex">
    <AccordionPrimitive.Trigger
      ref={ref}
      className={cn(
        "sf-acc-trigger flex flex-1 items-center justify-between px-[var(--acc-px,0px)] py-[var(--acc-py,1rem)] text-[length:var(--acc-size,100%)] font-[number:var(--acc-weight,500)] leading-[var(--acc-leading)] transition-colors duration-200 ease-out hover:underline [&[data-state=open]>svg]:rotate-180",
        "uplift:duration-fast uplift:hover:no-underline uplift:hover:text-primary uplift:focus-visible:outline-none uplift:focus-visible:ring-2 uplift:focus-visible:ring-ring uplift:focus-visible:ring-offset-2 uplift:focus-visible:ring-offset-background",
        className
      )}
      {...props}
    >
      {children}
      <ChevronDown className="h-4 w-4 shrink-0 transition-transform duration-200 uplift:size-[18px] uplift:text-muted-foreground uplift:duration-base uplift:ease-out" />
    </AccordionPrimitive.Trigger>
  </AccordionPrimitive.Header>
))
AccordionTrigger.displayName = AccordionPrimitive.Trigger.displayName

const AccordionContent = React.forwardRef<
  React.ElementRef<typeof AccordionPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof AccordionPrimitive.Content>
>(({ className, children, ...props }, ref) => (
  <AccordionPrimitive.Content
    ref={ref}
    // The open/close height is owned by the two keyframe animations below, so
    // the transition here only needs to cover colour. `transition-all` would
    // additionally arm an implicit height transition against them.
    className="overflow-hidden text-sm transition-colors duration-200 ease-out data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down uplift:text-[0.9375rem] uplift:leading-relaxed uplift:text-muted-foreground"
    {...props}
  >
    <div className={cn("sf-acc-body pb-[var(--acc-body-pb,1rem)] pt-0", className)}>{children}</div>
  </AccordionPrimitive.Content>
))

AccordionContent.displayName = AccordionPrimitive.Content.displayName

export { Accordion, AccordionItem, AccordionTrigger, AccordionContent }
