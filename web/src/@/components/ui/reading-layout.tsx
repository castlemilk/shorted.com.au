import type { ReactNode } from "react";

import { cn } from "~/@/lib/utils";

export interface ReadingLayoutProps {
  /** A 300px side rail; it sticks under the header on a large screen. */
  aside?: ReactNode;
  className?: string;
  children: ReactNode;
}

/**
 * A 720px reading column, centred. With an `aside`, a 300px rail sits to its
 * right from the `lg` breakpoint and sticks 96px from the top while the column
 * scrolls; below it, the rail follows the column at the same measure.
 */
export function ReadingLayout({ aside, className, children }: ReadingLayoutProps) {
  const main = <div className="mx-auto flex w-full min-w-0 max-w-[720px] flex-col gap-7">{children}</div>;
  if (!aside) return <div className={cn("w-full min-w-0", className)}>{main}</div>;
  return (
    <div
      className={cn(
        "grid w-full min-w-0 items-start gap-10 lg:grid-cols-[minmax(0,720px)_300px] lg:justify-center lg:gap-x-16",
        className,
      )}
    >
      {main}
      <aside className="mx-auto flex w-full min-w-0 max-w-[720px] flex-col gap-4 lg:sticky lg:top-24 lg:max-w-none">
        {aside}
      </aside>
    </div>
  );
}

export default ReadingLayout;
