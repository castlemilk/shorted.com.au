import type { ReactNode } from "react";
import "~/@/components/gamma/gamma-bridge.css";
import "~/@/components/gamma/gamma.css";
import "~/@/components/gamma/DataTable.css";
import "~/styles/uplift/ideas.css";
import "~/styles/uplift/flow.css";
import "~/styles/uplift/people.css";
import { OwnershipNav } from "~/@/components/ownership/workspace/ownership-nav";
import { Slot } from "~/@/components/uplift/slot";

/**
 * The ownership workspace's bar above its redrawn pages, as app/ownership/layout.tsx, which also
 * loads the Gamma stylesheets once for every page. `sh-own` sets the charts' colours.
 */
export default function OwnershipLayout({ children }: { children: ReactNode }) {
  return (
    <div className="sh-space sh-own">
      <OwnershipNav />
      <Slot>{children}</Slot>
    </div>
  );
}
