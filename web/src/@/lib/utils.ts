import type React from "react"
import { type ClassValue, clsx } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

/**
 * tailwind-merge reads class names, not the Tailwind config, so it has to be
 * told which of the theme's own names are sizes, shadows and durations.
 * Without this `cn("text-h1", "text-h2")` keeps both (it takes an unknown
 * `text-*` for a colour) and the stylesheet's order decides. Keep these lists
 * in step with `fontSize`, `boxShadow` and `transitionDuration` in
 * tailwind.config.ts; `cn.test.ts` holds them together.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: ["display", "h1", "h2", "h3", "label", "kicker", "figure-lg"] }],
      shadow: [{ shadow: ["highlight", "pop"] }],
      duration: [{ duration: ["fast", "base", "slow"] }],
    },
  },
})

/** Class names joined, with a later Tailwind class winning over an earlier one it conflicts with. */
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export const formatNumber = (num: number, decimalPlaces = 1) => {
  if (num >= 1e9) {
      return (num / 1e9).toFixed(decimalPlaces).replace(/\.0$/, '') + 'B';
  }
  if (num >= 1e6) {
      return (num / 1e6).toFixed(decimalPlaces).replace(/\.0$/, '') + 'M';
  }
  if (num >= 1e3) {
      return (num / 1e3).toFixed(decimalPlaces).replace(/\.0$/, '') + 'K';
  }
  return num.toString();
}

/**
 * True for an unmodified left click. Link onClick handlers that intercept
 * navigation (e.g. the locked-nav signin bounce) must let modified clicks
 * (cmd/ctrl/shift/alt, middle-click) fall through to the browser so
 * open-in-new-tab keeps working.
 */
export function isPlainLeftClick(e: React.MouseEvent): boolean {
  return (
    e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey
  );
}
