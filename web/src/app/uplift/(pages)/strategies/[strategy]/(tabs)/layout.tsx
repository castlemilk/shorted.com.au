import type { ReactNode } from "react";
import "~/styles/uplift/chart.css";
import "~/styles/uplift/kept-page.css";

/** The tabs that keep the current page's content, restyled as (kept)/layout.tsx does. */
export default function StrategyTabLayout({ children }: { children: ReactNode }) {
  return <div className="sh-kept sh-keptpage sh-profile-tab">{children}</div>;
}
