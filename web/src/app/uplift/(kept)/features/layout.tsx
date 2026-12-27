import type { ReactNode } from "react";
import { Slot } from "~/@/components/uplift/slot";

/** A name for these pages' own rules in `kept-page.css`: their amber marks are the old look's. */
export default function FeaturesLayout({ children }: { children: ReactNode }) {
  return (
    <div className="sh-features">
      <Slot>{children}</Slot>
    </div>
  );
}
