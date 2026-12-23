import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { cn } from "~/@/lib/utils";
import { kicker, lede, pageTitle } from "~/@/lib/uplift/typography";

// An internal reference, not a marketing page: out of the index and the sitemap.
export const metadata: Metadata = {
  title: "Design system",
  description: "Tokens, type and components for shorted.",
  robots: { index: false, follow: false },
};

/**
 * One page per part of the kit, so a part is one file to open and one route
 * to look at. A new part is a line here, a page beside this file and a
 * section in `sections/`.
 */
const PARTS = [
  ["/design-system", "Foundations"],
  ["/design-system/controls", "Controls"],
  ["/design-system/surfaces", "Surfaces"],
  ["/design-system/data", "Data"],
  ["/design-system/lists", "Lists"],
  ["/design-system/charts", "Charts"],
] as const;

export default function DesignSystemLayout({ children }: { children: ReactNode }) {
  return (
    <main className="container pb-24 pt-10">
      <header className="max-w-[48rem]">
        <p className={kicker}>Design system</p>
        <h1 className={cn(pageTitle, "mt-3")}>One kit, two themes</h1>
        <p className={lede}>
          Every surface on shorted is drawn from the tokens and components shown here. A token value
          on the foundations page is checked against the stylesheet by a test, so it cannot drift
          from what ships.
        </p>
      </header>
      <nav aria-label="Design system" className="mt-8 flex flex-wrap gap-x-5 gap-y-2 border-b border-border pb-4 text-sm">
        {PARTS.map(([href, label]) => (
          <Link
            key={href}
            href={href}
            prefetch={false}
            className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            {label}
          </Link>
        ))}
      </nav>
      {children}
    </main>
  );
}
