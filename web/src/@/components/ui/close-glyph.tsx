"use client"

import { Cross2Icon } from "@radix-ui/react-icons"
import { X } from "lucide-react"

import { useUiVariant } from "@/hooks/use-ui-variant"

/**
 * The glyph in a dialog's or sheet's close button: today's Radix cross, or the
 * uplift's Lucide X (docs/feature/ui-uplift/design.md, way 6). Both mount it
 * inside their Radix portal, which renders only in the browser and only after
 * hydration, so the look is already known here and nothing flashes.
 */
export function CloseGlyph() {
  return useUiVariant() === "uplift" ? (
    <X className="block h-4 w-4" aria-hidden="true" />
  ) : (
    <Cross2Icon className="h-4 w-4" />
  )
}
