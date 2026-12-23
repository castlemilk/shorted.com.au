import { useId, type ReactNode } from "react";

import { cn } from "~/@/lib/utils";

export interface ChartCardProps {
  /** The chart's name; also names the section for a screen reader. */
  title: string;
  /** One line under the title: what is measured, over what. */
  subtitle?: ReactNode;
  /** Controls at the right of the head: a range picker, a view switch, a share button. */
  actions?: ReactNode;
  /** Source and date line under a hairline at the foot. */
  footnote?: ReactNode;
  /** The title's heading level: 3 (default) inside a section, 2 when the card is the section. */
  headingLevel?: 2 | 3;
  className?: string;
  children: ReactNode;
}

/**
 * A card that holds one chart: a head (title, subtitle, actions at the right,
 * wrapping under the title on a narrow screen), the body, and a footnote.
 */
export function ChartCard({
  title,
  subtitle,
  actions,
  footnote,
  headingLevel = 3,
  className,
  children,
}: ChartCardProps) {
  const id = useId();
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-6 text-card-foreground shadow-highlight",
        className,
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Heading id={id} className="m-0 font-display text-h3 text-balance">
            {title}
          </Heading>
          {subtitle ? (
            <p className="mt-1 text-label font-normal text-muted-foreground text-pretty">{subtitle}</p>
          ) : null}
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </header>
      <div className="min-w-0">{children}</div>
      {footnote ? (
        <footer className="border-t border-border-subtle pt-3 text-xs leading-normal text-muted-foreground">
          {footnote}
        </footer>
      ) : null}
    </section>
  );
}

export default ChartCard;
