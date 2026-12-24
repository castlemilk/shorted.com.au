import type { ReactNode } from "react";

/** A name for these pages' own rules in `kept-page.css`: their amber marks are the old look's. */
export default function FeaturesLayout({ children }: { children: ReactNode }) {
  return <div className="sh-features">{children}</div>;
}
