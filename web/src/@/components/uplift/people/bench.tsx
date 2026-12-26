import type { ReactNode } from "react";
import { WorkspacePage } from "~/@/components/workspace/workspace-page";
import { cx } from "../format";

/** An ownership chart as it is on the current site, with the rail that reads what is chosen on it. */
export function Bench({ inspector, children, className }: { inspector?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cx("sh-kept sh-explorer sh-bench", className)}>
      <WorkspacePage inspector={inspector}>{children}</WorkspacePage>
    </div>
  );
}
