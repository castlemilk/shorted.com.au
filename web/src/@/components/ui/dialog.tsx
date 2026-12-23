"use client"

import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"

import { cn } from "~/@/lib/utils"
import { CloseGlyph } from "~/@/components/ui/close-glyph"

const Dialog = DialogPrimitive.Root

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = DialogPrimitive.Close

/*
 * Under the UI uplift (`<html data-ui="uplift">`, src/styles/uplift/surfaces.css)
 * the dialog takes the popover fill, the 16px corner at every width, a margin
 * on a phone, the pop shadow, a quieter scrim and the display face for its
 * title. Root size, fill, corner and the title's leading read component
 * variables whose classic values are main's, so a caller's class still wins in
 * both looks. The close glyph is drawn twice and one is hidden by the look.
 */
const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-[var(--overlay-scrim,theme(colors.black/80%))] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content>
>(({ className, children, ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        "fixed left-[50%] top-[50%] z-50 sf-overlay grid w-[var(--dialog-w,100%)] max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 rounded-[var(--dialog-radius,0px)] border bg-[hsl(var(--overlay-bg,var(--background)))] p-6 shadow-lg uplift:shadow-pop duration-200 data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:rounded-[var(--dialog-radius-sm,var(--radius))]",
        className
      )}
      {...props}
    >
      {children}
      {/* -m-2 p-2 grows the 16px glyph to a 32px tap target without moving
          it: the padding adds 8px on every side and the negative margin
          takes the same 8px back out of the right/top offset. */}
      <DialogPrimitive.Close className="absolute right-4 top-4 -m-2 p-2 rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[state=open]:bg-accent data-[state=open]:text-muted-foreground uplift:rounded-md uplift:opacity-100 uplift:transition-colors uplift:duration-fast uplift:ease-out uplift:text-muted-foreground uplift:hover:text-foreground uplift:data-[state=open]:bg-transparent uplift:data-[state=open]:hover:bg-accent uplift:focus:ring-0 uplift:focus:ring-offset-0 uplift:focus-visible:ring-2 uplift:focus-visible:ring-offset-2">
        <CloseGlyph />
        <span className="sr-only">Close</span>
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPortal>
))
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col space-y-1.5 text-center sm:text-left",
      className
    )}
    {...props}
  />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      "flex flex-col-reverse gap-[var(--overlay-footer-gap,normal)] sm:flex-row sm:justify-end sm:space-x-2 uplift:sm:space-x-0",
      className
    )}
    {...props}
  />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "sf-overlay-title text-lg font-semibold leading-[var(--dialog-title-leading,1)] tracking-[var(--dialog-title-tracking,-0.025em)]",
      className
    )}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}