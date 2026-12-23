"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";

import { cn } from "~/@/lib/utils";
import { Logo } from "~/@/components/ui/logo";
import { UserAuthNav } from "./user-auth-nav";
import { NavSearchInput } from "./nav-search-input";
import { MobileNav } from "./mobile-nav";
import { ThemeToggle } from "./theme-toggle";
import { BAR_LINKS, SITE_MENUS, isActivePath } from "./site-nav-data";
import { NavMenuPanel, NavMenuTrigger, barLinkClass, useNavMenus } from "./site-nav-menu";

export { isActivePath } from "./site-nav-data";

interface MainNavProps {
  /** Show the stock search (from xl). Off on the home page, which has its own. */
  search?: boolean;
  /** The theme control at the pill's end (from lg; the sheet carries it below). */
  modeToggle?: React.ReactNode;
}

/**
 * The floating pill: the brand, the two menus and the bar links (from lg),
 * then search, the account and the theme, and the mobile menu button (below
 * lg). Each menu's panel sits right after its button in the DOM, so Tab walks
 * from the button into the open panel, and hangs under the pill.
 */
export const MainNav = ({ search = true, modeToggle }: MainNavProps) => {
  const pathname = usePathname();
  const { data: session } = useSession();
  const pillRef = React.useRef<HTMLDivElement>(null);
  const menus = useNavMenus(pillRef);
  const showSearch = search && !pathname?.startsWith("/docs/api");

  return (
    <div
      ref={pillRef}
      className={cn(
        "pointer-events-auto relative mx-auto flex h-14 w-full max-w-[1232px] items-center gap-3 rounded-full border border-border pl-4 pr-1.5 lg:gap-5 lg:pl-5 lg:pr-2",
        "bg-card/80 shadow-highlight backdrop-blur-xl backdrop-saturate-[1.2]",
      )}
    >
      <Link
        href="/"
        prefetch={false}
        aria-label="shorted home"
        className="inline-flex shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <Logo size={26} />
      </Link>

      <nav aria-label="Main" className="hidden min-w-0 items-center gap-0.5 lg:flex">
        {SITE_MENUS.map((menu) => (
          <React.Fragment key={menu.id}>
            <NavMenuTrigger menu={menu} state={menus} pathname={pathname} />
            <NavMenuPanel menu={menu} state={menus} pathname={pathname} signedIn={!!session} />
          </React.Fragment>
        ))}
        {BAR_LINKS.map((link) => {
          const active = isActivePath(pathname, link.href);
          const Icon = link.icon;
          return (
            <Link
              key={link.href}
              href={link.href}
              prefetch={false}
              aria-current={active ? "page" : undefined}
              className={barLinkClass(active)}
            >
              {Icon ? <Icon className="h-4 w-4" aria-hidden="true" /> : null}
              {link.title}
            </Link>
          );
        })}
      </nav>

      <div className="ml-auto flex min-w-0 shrink-0 items-center gap-1.5">
        {showSearch ? (
          <div className="hidden xl:block">
            <NavSearchInput />
          </div>
        ) : null}
        <UserAuthNav />
        <div className="hidden lg:block">{modeToggle ?? <ThemeToggle />}</div>
        <MobileNav />
      </div>
    </div>
  );
};
