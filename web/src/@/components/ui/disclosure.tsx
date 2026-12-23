import { ChevronDown } from "lucide-react";

import { cn } from "~/@/lib/utils";

/**
 * Collapsible section built on native <details>/<summary>.
 *
 * WHY NATIVE, NOT A JS ACCORDION:
 *  - the body is server-rendered into the HTML, so crawlers and AI bots read
 *    the full text whether or not the panel is open (Google indexes
 *    accordion/tab content and, under mobile-first indexing, weights it
 *    normally). A `useState` accordion would render nothing until hydration;
 *  - zero client JS, so this costs nothing against the homepage bundle budget
 *    — see [[seo-embed-backlinks]]: `/` sits at its 185kB ceiling;
 *  - keyboard and screen-reader behaviour comes free, and it still works if
 *    hydration fails.
 *
 * This is a server component on purpose. Do not add onClick handlers.
 *
 * Under the UI uplift (`<html data-ui="uplift">`) the look changes with CSS
 * only: a full hairline above each disclosure (and below the last), a 56px
 * summary row, a 16px semibold title, an optional `meta` at the right and a
 * wider body. The rule widths and colour read component variables whose
 * classic values are main's (src/styles/uplift/surfaces.css).
 */
export interface DisclosureProps {
  /** Visible summary line. Pass a heading element to keep document outline. */
  title: React.ReactNode;
  /** Optional one-line hint shown next to the title when collapsed. */
  hint?: string;
  /** Right-aligned detail in the summary row, such as "100 stocks, 11 Dec 2026". */
  meta?: React.ReactNode;
  /** Start expanded. */
  defaultOpen?: boolean;
  className?: string;
  children: React.ReactNode;
}

export function Disclosure({
  title,
  hint,
  meta,
  defaultOpen = false,
  className,
  children,
}: DisclosureProps) {
  return (
    <details
      open={defaultOpen}
      className={cn(
        "sf-disc group border-[color:var(--disc-line,hsl(var(--border)_/_0.6))] border-t-[length:var(--disc-rule-top,0px)] border-b-[length:var(--disc-rule-bottom,1px)] last:border-b-0 uplift:last-of-type:border-b",
        className,
      )}
    >
      <summary
        className={cn(
          "flex cursor-pointer list-none items-center justify-between gap-3 py-3",
          "text-sm font-medium text-foreground transition-colors hover:text-primary",
          // Safari renders a disclosure triangle without this.
          "[&::-webkit-details-marker]:hidden",
          "uplift:min-h-14 uplift:rounded-md uplift:px-1",
          "uplift:focus-visible:outline-none uplift:focus-visible:ring-2 uplift:focus-visible:ring-ring uplift:focus-visible:ring-offset-2 uplift:focus-visible:ring-offset-background",
        )}
      >
        {/* The uplift's 16px semibold title type is set here and inherited;
            the hint keeps its own size and weight. */}
        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 uplift:flex-1 uplift:gap-y-0.5 uplift:text-base uplift:font-semibold uplift:leading-[22px]">
          {title}
          {hint && (
            <span className="text-xs font-normal text-muted-foreground">
              {hint}
            </span>
          )}
        </span>
        {meta ? (
          <span className="shrink-0 text-label font-normal text-muted-foreground">
            {meta}
          </span>
        ) : null}
        <ChevronDown
          className="h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180 uplift:size-[18px] uplift:duration-base uplift:ease-out"
          aria-hidden="true"
        />
      </summary>
      <div className="pb-4 text-sm text-muted-foreground uplift:max-w-[760px] uplift:px-1 uplift:pb-5 uplift:text-[0.9375rem] uplift:leading-relaxed uplift:[&_p+p]:mt-2.5">
        {children}
      </div>
    </details>
  );
}

export default Disclosure;
