import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { useId, type ReactNode } from "react";

import { Kicker } from "~/@/components/ui/kicker";
import { cn } from "~/@/lib/utils";

export interface FeatureCardProps {
  kicker?: string;
  /** The lead item's headline (an h2). */
  title: string;
  /** Where the title and the call to action go. */
  href?: string;
  /** The picture: whatever the caller has (an `Art`, a `SectorIcon` on a panel, a chart). */
  media?: ReactNode;
  /** A small mono line under the body: a date, a source. */
  meta?: ReactNode;
  /** The call to action's label; shown only with `href`. */
  cta?: string;
  /** Picture on the right instead of the left. */
  reverse?: boolean;
  className?: string;
  /** The standfirst: a string is set as a paragraph. */
  children?: ReactNode;
}

/**
 * A wide card: a picture on one side, the lead item on the other. The two
 * halves wrap into a stack on a narrow screen (picture first).
 */
export function FeatureCard({
  kicker,
  title,
  href,
  media,
  meta,
  cta,
  reverse = false,
  className,
  children,
}: FeatureCardProps) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "flex min-w-0 flex-wrap items-stretch overflow-hidden rounded-xl border bg-card text-card-foreground shadow-highlight",
        reverse && "flex-row-reverse",
        className,
      )}
    >
      {media ? <div className="relative min-w-0 flex-[5_1_420px] bg-sunken">{media}</div> : null}
      <div className="flex min-w-0 flex-[6_1_440px] flex-col justify-center gap-3.5 p-6 sm:p-8">
        {kicker ? <Kicker>{kicker}</Kicker> : null}
        <h2 id={id} className="m-0 font-display text-h2 text-balance sm:text-[1.875rem] sm:leading-9 sm:tracking-[-0.025em]">
          {href ? (
            <Link
              href={href}
              prefetch={false}
              className="rounded-sm text-inherit transition-colors duration-fast ease-out hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              {title}
            </Link>
          ) : (
            title
          )}
        </h2>
        {typeof children === "string" ? (
          <p className="m-0 text-base leading-[26px] text-muted-foreground text-pretty">{children}</p>
        ) : (
          children
        )}
        {meta ? <p className="m-0 font-mono text-xs text-muted-foreground">{meta}</p> : null}
        {cta && href ? (
          <div className="mt-1.5 flex gap-3">
            <Link
              href={href}
              prefetch={false}
              className="inline-flex h-10 items-center gap-2 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors duration-fast ease-out hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
            >
              {cta}
              <ArrowRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
        ) : null}
      </div>
    </section>
  );
}

export default FeatureCard;
