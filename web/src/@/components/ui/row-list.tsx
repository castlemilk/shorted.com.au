import Link from "next/link";
import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";

import { safeExternalHref, safeLinkHref } from "~/@/lib/safe-external-href";
import { cn } from "~/@/lib/utils";

export interface RowListItem {
  /** A stable key; the href is used when absent. */
  id?: string;
  title: ReactNode;
  href: string;
  /** A muted line under the title. */
  meta?: ReactNode;
  /** A 132px column before the title: a date, a logo, a badge. */
  lead?: ReactNode;
  /** Something at the right: a figure, a badge. */
  trail?: ReactNode;
  /** Opens in a new tab, with an external cue. */
  external?: boolean;
}

export interface RowListProps {
  rows: readonly RowListItem[];
  /** Names the list for a screen reader. */
  label?: string;
  className?: string;
}

const titleClass =
  "rounded-sm text-base font-medium text-foreground transition-colors duration-fast ease-out hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";

/**
 * Link rows in one card: an optional lead column, a title with a meta line, a
 * trail. Rows often carry URLs from data, so an external href must be http(s)
 * and an internal one our own path; a row whose href fails shows its title as
 * plain text rather than a link that could run script.
 */
export function RowList({ rows, label, className }: RowListProps) {
  return (
    <ul
      aria-label={label}
      className={cn(
        "m-0 min-w-0 list-none rounded-xl border bg-card p-0 text-card-foreground shadow-highlight",
        className,
      )}
    >
      {rows.map((row, i) => {
        const href = row.external
          ? safeExternalHref(row.href)
          : safeLinkHref(row.href);
        return (
          <li
            key={row.id ?? `${row.href}-${i}`}
            className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-border-subtle px-5 py-4 first:border-t-0"
          >
            {row.lead ? (
              <span className="flex flex-none basis-[132px] flex-col gap-1.5">
                {row.lead}
              </span>
            ) : null}
            <span className="flex min-w-0 flex-[1_1_320px] flex-col gap-1">
              {href && row.external ? (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={titleClass}
                >
                  {row.title}
                  <ExternalLink
                    className="ml-1.5 inline-block size-3.5 -translate-y-px align-middle text-muted-foreground"
                    aria-hidden="true"
                  />
                  <span className="sr-only"> (opens in a new tab)</span>
                </a>
              ) : href ? (
                <Link href={href} prefetch={false} className={titleClass}>
                  {row.title}
                </Link>
              ) : (
                <span className="text-base font-medium text-foreground">
                  {row.title}
                </span>
              )}
              {row.meta ? (
                <span className="text-label font-normal text-muted-foreground">
                  {row.meta}
                </span>
              ) : null}
            </span>
            {row.trail ? (
              <span className="flex flex-none items-center gap-4">
                {row.trail}
              </span>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

export default RowList;
