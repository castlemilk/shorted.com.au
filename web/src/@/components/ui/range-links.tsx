import Link from "next/link";

import { cn } from "~/@/lib/utils";

/*
 * The look the range picker, the segmented control and the range links share
 * (DESIGN.md, `.sh-range` / `.sh-range-opt`): a sunken track with mono option
 * labels, the chosen option raised out of it on a card fill with a hairline.
 * Plain class strings, kept in this server module so `RangeLinks` can use
 * them; the client `RangePicker` imports them from here.
 */

/** The track. */
export const rangeTrack =
  "inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-md border border-border bg-sunken p-[3px] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden";

/** One option at rest, with its hover and focus. The chosen state is `rangeOptionActive`. */
export const rangeOption =
  "inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-[5px] font-mono font-medium text-muted-foreground transition-[color,background-color,box-shadow] duration-fast ease-out hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring";

/** The chosen option: raised on a card fill with a hairline, in the page's ink. */
export const rangeOptionActive = "bg-card text-foreground shadow-[0_0_0_1px_hsl(var(--border))]";

/** Option heights: `sm` is the design's 26px; `md` is 32px, so the whole track is a 40px target. */
export const rangeOptionSize = {
  sm: "h-[26px] min-w-9 px-2 text-xs",
  md: "h-8 min-w-10 px-3 text-[13px]",
} as const;

export type RangeSize = keyof typeof rangeOptionSize;

export interface RangeLinkItem {
  label: string;
  href: string;
  /** The page this link is: marked `aria-current="page"` and drawn raised. */
  current?: boolean;
}

/**
 * The range picker's look when each option is its own URL (a period in the
 * path or the query string), so the choice works with JavaScript off and a
 * crawler can follow it. A `<nav>` of links, the current one marked
 * `aria-current="page"`. Links never prefetch: each is a whole page.
 *
 * Use `RangePicker` instead when the choice only changes state on this page.
 */
export function RangeLinks({
  items,
  label = "Time range",
  size = "sm",
  className,
}: {
  items: readonly RangeLinkItem[];
  /** The nav's accessible name. */
  label?: string;
  size?: RangeSize;
  className?: string;
}) {
  return (
    <nav aria-label={label} className={cn(rangeTrack, className)}>
      {items.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          prefetch={false}
          aria-current={item.current ? "page" : undefined}
          className={cn(rangeOption, rangeOptionSize[size], item.current && rangeOptionActive)}
        >
          {item.label}
        </Link>
      ))}
    </nav>
  );
}
