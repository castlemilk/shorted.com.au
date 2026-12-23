"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowUpRight, Lock, Menu, Sparkles } from "lucide-react";

import { cn } from "~/@/lib/utils";
import { Logo } from "~/@/components/ui/logo";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "~/@/components/ui/sheet";
import { useSubscription } from "~/@/hooks/use-subscription";
import { SignOut } from "~/@/components/ui/sign-out";
import { ThemeChoice } from "./theme-toggle";
import {
  ACCOUNT_LINKS,
  ADMIN_LINKS,
  BAR_LINKS,
  SITE_MENUS,
  activeItemHref,
  isActivePath,
  signInHref,
  type SiteNavItem,
} from "./site-nav-data";
import { useLockedClick } from "./site-nav-menu";
import { ctaPillClass, ghostPillClass } from "./user-auth-nav";

const groupTitle = "px-3 pb-1 pt-4 font-mono text-kicker uppercase text-muted-foreground";

/**
 * The header below lg: a round menu button in the pill that opens a sheet with
 * both menus' items as grouped links, the bar links, the account (Sign in and
 * Get Premium, or the account links), and the theme. A Radix Sheet traps focus
 * and locks the page's scroll while open, and portals to <body>, so it is never
 * positioned against the blurred pill.
 */
export function MobileNav() {
  const [open, setOpen] = React.useState(false);
  const pathname = usePathname();
  const { data: session, status } = useSession();
  const { isPremium } = useSubscription();
  const onLockedClick = useLockedClick();
  const signedIn = !!session;

  const row = (item: SiteNavItem, active: boolean) => {
    const locked = !!item.requiresAuth && !signedIn;
    const isActive = active && !locked;
    const Icon = item.icon;
    return (
      <li key={item.href + item.title}>
        <Link
          href={item.href}
          prefetch={false}
          aria-current={isActive ? "page" : undefined}
          title={locked ? "Sign in to access" : undefined}
          onClick={(e) => {
            setOpen(false);
            onLockedClick(e, item.href, locked);
          }}
          className={cn(
            "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-colors duration-fast ease-out hover:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
            isActive ? "text-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {Icon ? <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /> : null}
          <span className="flex-1">{item.title}</span>
          {isActive ? <span aria-hidden="true" className="size-[5px] rounded-full bg-primary" /> : null}
          {locked ? <Lock className="h-3.5 w-3.5" aria-hidden="true" /> : null}
        </Link>
      </li>
    );
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button
          type="button"
          aria-label={open ? "Close menu" : "Open menu"}
          className="hit-target-touch inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-foreground transition-colors duration-fast ease-out hover:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background lg:hidden"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
      </SheetTrigger>
      <SheetContent side="right" className="flex w-[min(22rem,88vw)] flex-col gap-0 border-border bg-background p-0">
        <div className="flex h-16 shrink-0 items-center border-b border-border px-5">
          <Link href="/" prefetch={false} aria-label="shorted home" onClick={() => setOpen(false)} className="rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Logo size={26} />
          </Link>
          <SheetTitle className="sr-only">Menu</SheetTitle>
          <SheetDescription className="sr-only">Every section of shorted, and your account.</SheetDescription>
        </div>

        <nav aria-label="Main" className="flex-1 overflow-y-auto overscroll-contain px-3 pb-6">
          {SITE_MENUS.map((menu) => {
            const activeHref = activeItemHref(pathname, menu.items);
            return (
              <div key={menu.id}>
                <p className={groupTitle}>{menu.label}</p>
                <ul>{menu.items.map((item) => row(item, item.href === activeHref))}</ul>
              </div>
            );
          })}
          <p className={groupTitle}>More</p>
          <ul>{BAR_LINKS.map((item) => row(item, isActivePath(pathname, item.href)))}</ul>

          {status === "loading" ? null : signedIn ? (
            <>
              <p className={groupTitle}>Account</p>
              <ul>
                {ACCOUNT_LINKS.map((item) => row(item, isActivePath(pathname, item.href)))}
                {session?.user?.isAdmin ? ADMIN_LINKS.map((item) => row(item, false)) : null}
                {!isPremium ? (
                  <li>
                    <Link
                      href="/pricing"
                      prefetch={false}
                      onClick={() => setOpen(false)}
                      className="flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium text-primary hover:bg-foreground/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                    >
                      <Sparkles className="h-4 w-4" aria-hidden="true" />
                      Upgrade to Premium
                    </Link>
                  </li>
                ) : null}
              </ul>
              <div className="mt-1">
                <SignOut />
              </div>
            </>
          ) : (
            <div className="mt-5 flex flex-col gap-2 px-1">
              <Link
                href="/pricing"
                prefetch={false}
                onClick={() => setOpen(false)}
                className={cn(ctaPillClass, "justify-center")}
              >
                Get Premium
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link
                href={signInHref(pathname ?? "/")}
                prefetch={false}
                rel="nofollow"
                onClick={() => setOpen(false)}
                className={cn(ghostPillClass, "border border-border")}
              >
                Sign in
              </Link>
            </div>
          )}

          <p className={groupTitle}>Theme</p>
          <div className="px-1">
            <ThemeChoice />
          </div>
        </nav>
      </SheetContent>
    </Sheet>
  );
}
