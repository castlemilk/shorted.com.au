import Link from "next/link";
import type { ReactNode } from "react";

import { Kicker } from "~/@/components/ui/kicker";
import { pageTitle } from "~/@/lib/uplift/typography";
import { cn } from "~/@/lib/utils";

export interface Crumb {
  label: string;
  /** Omit on the current page. */
  href?: string;
}

export interface PageHeaderProps {
  /** The page's h1. */
  title: ReactNode;
  kicker?: string;
  /** The intro paragraph, held to the reading measure. */
  lead?: ReactNode;
  /** Breadcrumbs, root first; the last is the current page. */
  crumbs?: readonly Crumb[];
  /** Logos before the title, such as a `StockLogo` or a `LogoStack`. */
  logos?: ReactNode;
  /** A picture at the right on a wide screen (16:9), under the text on a narrow one. */
  media?: ReactNode;
  className?: string;
  /** Actions at the right of the title row. */
  children?: ReactNode;
}

const crumbLink =
  "rounded-sm text-inherit transition-colors duration-fast ease-out hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/**
 * The head of a page: breadcrumbs, a kicker, the title with its actions at
 * the right, and a lead paragraph. With `media`, the text and the picture sit
 * side by side from the `lg` breakpoint.
 */
export function PageHeader({ title, kicker, lead, crumbs, logos, media, className, children }: PageHeaderProps) {
  const body = (
    <header className={cn("flex min-w-0 flex-col gap-3", !media && className)}>
      {crumbs && crumbs.length > 0 ? (
        <nav aria-label="Breadcrumb">
          <ol className="m-0 flex list-none flex-wrap items-center gap-2 p-0 text-label font-normal text-muted-foreground">
            {crumbs.map((crumb, i) => {
              const last = i === crumbs.length - 1;
              return (
                <li key={`${crumb.label}-${i}`} className="inline-flex items-center gap-2">
                  {i > 0 ? <span aria-hidden="true">/</span> : null}
                  {crumb.href ? (
                    <Link
                      href={crumb.href}
                      prefetch={false}
                      aria-current={last ? "page" : undefined}
                      className={crumbLink}
                    >
                      {crumb.label}
                    </Link>
                  ) : (
                    <span aria-current={last ? "page" : undefined} className={last ? "text-foreground" : undefined}>
                      {crumb.label}
                    </span>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
      ) : null}
      {kicker ? <Kicker>{kicker}</Kicker> : null}
      <div className="flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
        <div className="flex min-w-0 flex-[1_1_520px] items-center gap-4">
          {logos ? <span className="inline-flex shrink-0 items-center">{logos}</span> : null}
          <h1 className={cn(pageTitle, "m-0 min-w-0")}>{title}</h1>
        </div>
        {children ? <div className="flex flex-none flex-wrap items-center gap-3 pt-1">{children}</div> : null}
      </div>
      {lead ? <p className="m-0 max-w-[720px] text-lg text-muted-foreground text-pretty">{lead}</p> : null}
    </header>
  );
  if (!media) return body;
  return (
    <div
      className={cn(
        "grid items-center gap-x-12 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(280px,460px)]",
        className,
      )}
    >
      {body}
      <div className="relative aspect-video w-full max-w-[560px] overflow-hidden rounded-2xl border bg-sunken lg:max-w-none">
        {media}
      </div>
    </div>
  );
}

export default PageHeader;
