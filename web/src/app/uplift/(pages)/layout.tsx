import type { ReactNode } from "react";
import "~/styles/uplift/kept.css";
import "~/styles/uplift/page.css";

/**
 * Pages redrawn for the uplift. Each is a `<main id="content" className="sh-page sh-page--flat">`
 * built from `@/components/uplift/page`, over the data and rules of the current page. A part of
 * the current page that is used as it is sits in `<div className="sh-kept">`.
 */
export default function RedrawnLayout({ children }: { children: ReactNode }) {
  return children;
}
