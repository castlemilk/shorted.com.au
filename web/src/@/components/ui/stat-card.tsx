import Link from "next/link";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { NotAvailable } from "~/@/components/ui/pending";
import { cn } from "~/@/lib/utils";

export interface StatCardProps {
  /** What the figure is ("Short interest"). */
  label: string;
  /** The figure, already formatted. `null` or `undefined` reads "n/a", never 0. */
  value: ReactNode;
  /** A unit set smaller after the figure ("%", "pp"). */
  unit?: string;
  /** A change line under the figure, usually a `Delta`. */
  delta?: ReactNode;
  /** A small trend at the bottom right, usually a `Sparkline`. */
  spark?: ReactNode;
  /** A badge or ticker at the top right. */
  badge?: ReactNode;
  /** A muted line at the foot: the date, the source, the window. */
  caption?: ReactNode;
  icon?: LucideIcon;
  /** The one figure on the page that matters most: a coral rule on the left. */
  emphasis?: boolean;
  /** Make the whole card a link. */
  href?: string;
  className?: string;
}

/** One key figure in a card: label, figure with its unit, a change, a trend. */
export function StatCard({
  label,
  value,
  unit,
  delta,
  spark,
  badge,
  caption,
  icon: Icon,
  emphasis = false,
  href,
  className,
}: StatCardProps) {
  const missing = value === null || value === undefined;
  const classes = cn(
    "relative flex min-w-0 flex-col gap-3 overflow-hidden rounded-xl border bg-card px-6 py-5 text-card-foreground shadow-highlight",
    emphasis &&
      "border-primary before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-primary before:content-['']",
    href &&
      "transition-colors duration-base ease-out hover:border-border-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
    href && emphasis && "hover:border-primary",
    className,
  );
  const body = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-label text-muted-foreground">
          {Icon ? <Icon className="size-4 shrink-0" aria-hidden="true" /> : null}
          {label}
        </span>
        {badge ? <span className="shrink-0">{badge}</span> : null}
      </div>
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="mb-1 flex items-baseline gap-0.5">
            {missing ? (
              <NotAvailable className="text-base" />
            ) : (
              <>
                <span className="font-mono text-figure-lg tracking-[-0.02em] tabular-nums">{value}</span>
                {unit ? (
                  <span className="font-mono text-lg font-medium text-muted-foreground">{unit}</span>
                ) : null}
              </>
            )}
          </div>
          {delta ? <div className="text-label font-normal">{delta}</div> : null}
        </div>
        {spark ? <div className="shrink-0">{spark}</div> : null}
      </div>
      {caption ? <p className="m-0 text-xs leading-snug text-muted-foreground">{caption}</p> : null}
    </>
  );
  if (href) {
    return (
      <Link href={href} prefetch={false} className={classes}>
        {body}
      </Link>
    );
  }
  return <div className={classes}>{body}</div>;
}

export default StatCard;
