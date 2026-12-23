import type { ReactNode } from "react";

import { kicker } from "~/@/lib/uplift/typography";
import { cn } from "~/@/lib/utils";

export interface KickerProps {
  /** The element: a paragraph by default, a span inside running text. */
  as?: "p" | "span" | "div";
  className?: string;
  children: ReactNode;
}

/**
 * The lead-in above a headline: mono, 11px, uppercase, 0.1em tracking, muted,
 * with a 6px coral square before it. The square is the one accent a section
 * head carries, so keep it to one per section and never inside a dense card
 * (use `eyebrow` from `@/lib/uplift/typography` for a quiet label there).
 */
export function Kicker({ as: Tag = "p", className, children }: KickerProps) {
  return <Tag className={cn(kicker, "m-0", className)}>{children}</Tag>;
}

export default Kicker;
