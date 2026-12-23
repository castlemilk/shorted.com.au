import type { LucideIcon } from "lucide-react";
import { useId, type ReactNode } from "react";

import { IconTile } from "~/@/components/ui/icon-tile";
import { cn } from "~/@/lib/utils";

export interface SideCardProps {
  title: string;
  /** A small neutral icon tile before the title. */
  icon?: LucideIcon;
  className?: string;
  children: ReactNode;
}

/** A small titled card for a side rail: related links, a definition, a source note. */
export function SideCard({ title, icon, className, children }: SideCardProps) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-6 text-sm text-card-foreground shadow-highlight",
        className,
      )}
    >
      <div className="flex items-center gap-2.5">
        {icon ? <IconTile icon={icon} size="sm" tone="neutral" /> : null}
        <h3 id={id} className="m-0 font-display text-[0.9375rem] font-semibold leading-5">
          {title}
        </h3>
      </div>
      {children}
    </section>
  );
}

export default SideCard;
