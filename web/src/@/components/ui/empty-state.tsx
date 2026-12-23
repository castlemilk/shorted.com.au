import { Bookmark, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { IconTile } from "~/@/components/ui/icon-tile";
import { cn } from "~/@/lib/utils";

export interface EmptyStateProps {
  /** What is empty, said plainly ("Your watchlist is empty"). */
  title: string;
  /** What to do about it, in one sentence. */
  body?: ReactNode;
  /** Default: a bookmark. */
  icon?: LucideIcon;
  /** The one next step: usually a Button or a link styled as one. */
  action?: ReactNode;
  className?: string;
}

/** A place with nothing in it yet: an icon, a heading, one line and one action, on a dashed outline. */
export function EmptyState({ title, body, icon = Bookmark, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-2.5 rounded-xl border border-dashed border-border-strong px-6 py-10 text-center text-foreground",
        className,
      )}
    >
      <IconTile icon={icon} size="lg" tone="coral" />
      <h3 className="mt-1.5 font-display text-h3 text-balance">{title}</h3>
      {body ? (
        <p className="mb-2 max-w-[340px] text-sm leading-normal text-muted-foreground text-pretty">{body}</p>
      ) : null}
      {action ? <div className="flex flex-wrap justify-center gap-3">{action}</div> : null}
    </div>
  );
}

export default EmptyState;
