import type { ReactNode } from "react";
import { Slot } from "~/@/components/uplift/slot";
import "~/styles/uplift/people.css";

/** Only the stylesheet: each page draws the section's links under its own heading. */
export default function PoliticiansLayout({ children }: { children: ReactNode }) {
  return (
    <div className="sh-people">
      <Slot>{children}</Slot>
    </div>
  );
}
