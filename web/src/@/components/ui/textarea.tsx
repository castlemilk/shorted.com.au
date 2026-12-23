import * as React from "react"

import { cn } from "@/lib/utils"
import { controlClasses } from "@/components/ui/input"

const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.ComponentProps<"textarea">
>(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        // Same focus treatment as <Input>: ring for contrast, amber bloom
        // behind it. See the note in input.tsx.
        "flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 text-base ring-offset-background transition-shadow duration-200 placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:shadow-amber-glow disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        controlClasses,
        className
      )}
      ref={ref}
      {...props}
    />
  )
})
Textarea.displayName = "Textarea"

export { Textarea }
