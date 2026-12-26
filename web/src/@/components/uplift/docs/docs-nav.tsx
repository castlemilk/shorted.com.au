"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import type { ApiNavGroup, ApiSearchEndpoint } from "~/@/components/docs/api-nav";
import { DOC_CLIENTS, DOC_PAGES, groupName } from "~/@/lib/uplift/docs";
import { usePublicPathname } from "~/@/lib/uplift/use-public-pathname";
import { cx } from "../format";
import { Icon } from "../primitives";

// The dialog that finds an endpoint. It also listens for Cmd+K, so it loads with the page's
// scripts and not with the first press.
const SearchDialog = dynamic(
  () => import("~/@/components/docs/search-dialog").then((m) => m.SearchDialog),
  { ssr: false },
);

/**
 * The docs' side menu: the pages, and in the API reference also the client guides, the
 * endpoints and the search over them. On a phone it is one closed row above the page.
 */
export function DocsNav({
  groups,
  endpoints,
}: {
  groups?: ApiNavGroup[];
  endpoints?: ApiSearchEndpoint[];
}) {
  const pathname = usePublicPathname();
  const [searching, setSearching] = useState(false);
  const [open, setOpen] = useState(false);
  const item = (href: string, label: React.ReactNode, key = href) => (
    <li key={key}>
      <Link
        href={href}
        prefetch={false}
        aria-current={pathname === href ? "page" : undefined}
        onClick={() => setOpen(false)}
      >
        {label}
      </Link>
    </li>
  );

  return (
    <div className="sh-docnav">
      <button
        type="button"
        className="sh-docnav-toggle"
        aria-expanded={open}
        aria-controls="docs-menu"
        onClick={() => setOpen(!open)}
      >
        <Icon name="menu" size={18} />
        Docs menu
        <Icon name="chevron-down" size={18} />
      </button>
      <nav id="docs-menu" aria-label="Docs" className={cx(open && "is-open")}>
        {endpoints && (
          <button type="button" className="sh-docnav-search" onClick={() => setSearching(true)}>
            <Icon name="search" size={16} />
            Find an endpoint
            <kbd>⌘K</kbd>
          </button>
        )}
        <ul>
          {DOC_PAGES.map(({ href, label }) => item(href, label))}
        </ul>
        {groups && (
          <>
            <h2>Using the API</h2>
            <ul>
              {item("/docs/api#authentication", "Authentication")}
              {item("/docs/api#rate-limits", "Rate limits")}
            </ul>
            <h2>Client guides</h2>
            <ul>{DOC_CLIENTS.map(({ slug, name }) => item(`/docs/api/clients/${slug}`, name))}</ul>
            <h2>Endpoints</h2>
            {groups.map((group) => {
              const here = group.endpoints.some(({ id }) => pathname === `/docs/api/${id}`);
              return (
                <details key={`${group.title}-${here}`} open={here}>
                  <summary>
                    {groupName(group.title)}
                    <span className="sh-num">{group.endpoints.length}</span>
                    <Icon name="chevron-down" size={16} />
                  </summary>
                  <ul>
                    {group.endpoints.map((endpoint) =>
                      item(
                        `/docs/api/${endpoint.id}`,
                        <>
                          <span className="sh-method">{endpoint.method}</span>
                          <span>{endpoint.summary ?? endpoint.path}</span>
                        </>,
                        endpoint.id,
                      ),
                    )}
                  </ul>
                </details>
              );
            })}
          </>
        )}
      </nav>
      {endpoints && (
        <SearchDialog endpoints={endpoints} open={searching} onOpenChange={setSearching} />
      )}
    </div>
  );
}
