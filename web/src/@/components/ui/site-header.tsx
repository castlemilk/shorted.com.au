"use client";

import { type FC, useCallback, useRef, useState } from "react";
import { MainNav } from "./main-nav";
import { ModeToggle } from "./mode-toggle";
import { useFlag } from "~/@/hooks/use-flag";
import { useFocusClearance } from "~/@/hooks/use-focus-clearance";
import { type NavItem } from "~/@/types/nav";

export interface NavItemWithGroup extends NavItem {
  /** If true, item shows directly in the nav bar. If false, it goes in "More" dropdown. */
  primary?: boolean;
}

const items: NavItemWithGroup[] = [
  // Primary — always visible in desktop nav
  // Anchor text matches the head query the /top hub targets.
  { title: "most shorted", href: "/top", primary: true },
  { title: "screener", href: "/screener", primary: true },
  // The stock picker moved from /picks; the old URLs 308 here (src/config/strategy-redirects.mjs).
  { title: "strategies", href: "/strategies", primary: true },
  // Battlegrounds moved to More (OD-2 fallback): at 1024 px the primary row overflows under the header controls.
  { title: "battlegrounds", href: "/battlegrounds" },
  { title: "housing", href: "/housing", primary: true },
  { title: "economy", href: "/economy", primary: true },
  // Visible with a lock when signed out — the intel workspace is the
  // flagship signed-in surface, so it stays discoverable on every page.
  { title: "politicians", href: "/politicians" },
    { title: "industry intel", href: "/industry-intelligence", requiresAuth: true, primary: true },
  // Secondary — grouped under "More" dropdown
  { title: "squeeze radar", href: "/squeeze-radar" },
  { title: "capital raisings", href: "/capital-raisings" },
  { title: "t+1 short flow", href: "/short-flow" },
  { title: "cash runway", href: "/cash-runway" },
  { title: "features", href: "/features" },
  { title: "pulse", href: "/pulse" },
  { title: "calculators", href: "/calculators" },
  { title: "templates", href: "/templates" },
  { title: "dashboard", href: "/dashboards", requiresAuth: true },
  { title: "AI chat", href: "/chat", requiresAuth: true },
  { title: "reports", href: "/reports" },
  { title: "statistics", href: "/statistics" },
  { title: "scans", href: "/scans" },
  { title: "ownership", href: "/ownership" },
  { title: "news", href: "/news" },
  { title: "portfolio", href: "/portfolio", requiresAuth: true },
  { title: "about", href: "/about" },
  { title: "technology", href: "/technology" },
  { title: "metrics", href: "/metrics" },
  { title: "blog", href: "/blog" },
];

const SiteHeader: FC = () => {
  // Asked when a menu is opened, and not before: the link is in the menus only, and a page
  // view should not cost a request. While the flag is off, its pages answer 404 (middleware.ts).
  const [menuOpened, setMenuOpened] = useState(false);
  const onMenuOpen = useCallback(() => setMenuOpened(true), []);
  const navItems = useFlag("politician-interests", { until: true, ask: menuOpened })
    ? items
    : items.filter((i) => i.href !== "/politicians");

  // Keyboard focus never lands under the header's translucent 0-64px band, on
  // any page (WCAG 2.2 SC 2.4.11). Stuck at top 0 from the first paint.
  const headerRef = useRef<HTMLElement>(null);
  useFocusClearance(headerRef, 0);

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-50 w-full border-b border-border/40 bg-background/80 backdrop-blur-xl saturate-150 supports-[backdrop-filter]:bg-background/60"
    >
      <div className="flex h-16 w-full items-center px-[min(0.75rem,12px)] [container:site-bar/inline-size] sm:px-4 md:px-6">
        <MainNav items={navItems} onMenuOpen={onMenuOpen} modeToggle={<ModeToggle />} />
      </div>
    </header>
  );
};

export default SiteHeader;
