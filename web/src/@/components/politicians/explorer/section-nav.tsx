import Link from "next/link";

import { PoliticsIcon } from "@/components/politicians/politics-icon";
import type { PoliticsIconName } from "@/components/politicians/politics-icons.generated";
import { POLITICS_FOCUS_RING } from "@/lib/politics/control-classes";

export type PoliticiansSectionKey =
  | "overview"
  | "changes"
  | "gifts"
  | "short-interest"
  | "donations"
  | "compare";

interface NavItem {
  key: PoliticiansSectionKey;
  href: string;
  label: string;
  icon: PoliticsIconName;
}

/** The cluster's pages, in the order both looks of its navigation give them. */
export const POLITICIANS_SECTIONS: readonly NavItem[] = [
  { key: "overview", href: "/politicians", label: "Overview", icon: "parliament" },
  {
    key: "changes",
    href: "/politicians/changes",
    label: "Additions & removals",
    icon: "entry-added",
  },
  {
    key: "gifts",
    href: "/politicians/gifts",
    label: "Gifts & travel",
    icon: "gifts",
  },
  {
    key: "short-interest",
    href: "/politicians/short-interest",
    label: "Short-interest overlap",
    icon: "shareholdings",
  },
  {
    key: "donations",
    href: "/politicians/donations",
    label: "Party donations",
    icon: "donation-receipt",
  },
  {
    key: "compare",
    href: "/politicians/compare",
    label: "Compare members",
    icon: "compare",
  },
];

/**
 * Shared section navigation across the Parliament's Portfolio cluster.
 *
 * Client-boundary safe (props + sprite icons only, no protobuf imports) so
 * every static ISR politician page shares one consistent wayfinding strip
 * without inflating client bundles or shifting horizontal layout on mobile.
 */
export function PoliticiansSectionNav({
  active,
}: {
  active?: PoliticiansSectionKey;
}) {
  return (
    <nav
      aria-label="Parliament's Portfolio sections"
      className="-mx-1 overflow-x-auto pb-1"
    >
      <ul className="inline-flex min-w-full items-center gap-1 rounded-xl border border-border/80 bg-muted/25 p-1 sm:min-w-0">
        {POLITICIANS_SECTIONS.map((item) => {
          const isCurrent = active === item.key;
          return (
            <li key={item.key} className="shrink-0">
              <Link
                href={item.href}
                prefetch={false}
                aria-current={isCurrent ? "page" : undefined}
                className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium whitespace-nowrap transition-[background-color,color,box-shadow,transform] active:scale-[0.96] sm:h-8 ${POLITICS_FOCUS_RING} ${
                  isCurrent
                    ? "bg-background text-foreground shadow-sm ring-1 ring-border/70"
                    : "text-muted-foreground hover:bg-background/60 hover:text-foreground"
                }`}
              >
                <PoliticsIcon
                  name={item.icon}
                  size={13}
                  className={isCurrent ? "opacity-100" : "opacity-75"}
                />
                <span>{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
