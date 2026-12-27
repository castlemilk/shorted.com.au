import type { ReactNode } from "react";
import { Slot } from "~/@/components/uplift/slot";
import "~/styles/uplift/kept.css";
import "~/styles/uplift/kept-page.css";

/**
 * The current site's pages, kept whole under the uplift's header and footer: the same
 * content, data and rules, restyled by `kept.css` and `kept-page.css`. A page that is
 * redrawn moves out of this group.
 */
export default function KeptLayout({ children }: { children: ReactNode }) {
  return (
    <div id="content" className="sh-kept sh-keptpage">
      <Slot>{children}</Slot>
    </div>
  );
}
