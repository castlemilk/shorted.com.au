import type { ReactNode } from "react";
import "~/@/components/gamma/gamma-bridge.css";
import "~/@/components/gamma/gamma.css";
import "~/styles/uplift/ideas.css";
import { StrategiesSubNav } from "~/@/components/strategies/strategies-sub-nav";
import { Slot } from "~/@/components/uplift/slot";

/**
 * The strategy workspace's own bar above its redrawn pages, as app/strategies/layout.tsx.
 * The Gamma stylesheets are for the explorer's sheet on a phone, as there. Pages still kept
 * get the bar from (kept)/strategies/layout.tsx, never from both.
 */
export default function StrategiesLayout({ children }: { children: ReactNode }) {
  return (
    <div className="sh-space">
      <StrategiesSubNav />
      <Slot>{children}</Slot>
    </div>
  );
}
