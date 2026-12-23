import type { ReactNode } from "react";

import { cn } from "~/@/lib/utils";
import { eyebrow, sectionTitle } from "~/@/lib/uplift/typography";

/**
 * The frame every part of /design-system is drawn in, so a new component's
 * specimen needs no layout of its own: a numbered `Section` per group and a
 * labelled `Specimen` per component or state.
 */
export function Section({
  id,
  title,
  intro,
  children,
}: {
  /** The anchor, and the in-page nav's target. */
  id: string;
  title: string;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-24 border-t border-border py-10">
      <h2 id={`${id}-title`} className={sectionTitle}>
        {title}
      </h2>
      {intro ? <p className="mt-2 max-w-[42.5rem] text-sm text-muted-foreground text-pretty">{intro}</p> : null}
      <div className="mt-6 grid gap-6">{children}</div>
    </section>
  );
}

/** One component, or one state of it, with the name a developer imports it by. */
export function Specimen({
  name,
  note,
  className,
  children,
}: {
  /** The export's name, or the state shown. */
  name: string;
  /** Where it lives or when to reach for it. */
  note?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-3">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className={eyebrow}>{name}</span>
        {note ? <span className="text-xs text-muted-foreground">{note}</span> : null}
      </div>
      <div className={cn("flex flex-wrap items-start gap-4", className)}>{children}</div>
    </div>
  );
}
