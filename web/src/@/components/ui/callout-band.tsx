import { useId, type ReactNode } from "react";

import { Kicker } from "~/@/components/ui/kicker";
import { sectionTitle } from "~/@/lib/uplift/typography";
import { cn } from "~/@/lib/utils";

export interface CalloutBandProps {
  kicker?: string;
  /** The band's heading (an h2). */
  title: string;
  className?: string;
  /** One paragraph or two, set at the lead size. */
  children: ReactNode;
}

/**
 * A band that closes a page or a long section: the heading on the left, a
 * paragraph at the lead size on the right, a coral rule down the left edge.
 * The two halves stack on a narrow screen.
 *
 * Named CalloutBand because `mdx/article-figures` already exports a Callout.
 */
export function CalloutBand({ kicker, title, className, children }: CalloutBandProps) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "relative flex flex-wrap gap-x-12 gap-y-4 overflow-hidden rounded-2xl border bg-card p-6 text-card-foreground shadow-highlight sm:p-8",
        "before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']",
        className,
      )}
    >
      <div className="flex flex-[1_1_240px] flex-col gap-2.5">
        {kicker ? <Kicker>{kicker}</Kicker> : null}
        <h2 id={id} className={cn(sectionTitle, "m-0")}>
          {title}
        </h2>
      </div>
      <div className="min-w-0 flex-[2_1_420px] text-lg leading-[30px] text-pretty [&_p+p]:mt-4 [&_p]:m-0">
        {children}
      </div>
    </section>
  );
}

export default CalloutBand;
