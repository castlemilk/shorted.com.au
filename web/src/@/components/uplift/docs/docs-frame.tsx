import type { ComponentProps, ReactNode } from "react";
import { DocsNav } from "./docs-nav";

/** A docs page: the side menu, then the page. The menu takes only the fields it draws. */
export function DocsFrame({
  children,
  ...nav
}: ComponentProps<typeof DocsNav> & { children: ReactNode }) {
  return (
    <main id="content" className="sh-page sh-page--flat sh-docs">
      <DocsNav {...nav} />
      <div className="sh-docs-main">{children}</div>
    </main>
  );
}
