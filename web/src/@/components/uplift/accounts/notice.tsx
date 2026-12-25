import type { ReactNode } from "react";
import type { IconName } from "../icons";
import { IconTile } from "../primitives";

/** One message in the middle of a page: what happened, and what to do next. */
export function Notice({
  icon,
  title,
  live,
  children,
  actions,
}: {
  icon: IconName;
  title: ReactNode;
  /** Says the message aloud when it takes the place of another. */
  live?: "status" | "alert";
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <section className="sh-notice" role={live}>
      <IconTile name={icon} size="lg" />
      <h1>{title}</h1>
      <div className="sh-notice-body">{children}</div>
      {actions && <div className="sh-actions">{actions}</div>}
    </section>
  );
}

export function Support() {
  return (
    <a className="sh-lnk" href="mailto:support@shorted.com.au">
      support@shorted.com.au
    </a>
  );
}
