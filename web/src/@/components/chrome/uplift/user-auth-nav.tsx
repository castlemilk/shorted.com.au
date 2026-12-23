"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { ArrowUpRight, Bell, Sparkles } from "lucide-react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/@/components/ui/dropdown-menu";
import Avatar from "~/@/components/ui/avatar";
import { useSubscription } from "~/@/hooks/use-subscription";
import { Skeleton } from "~/@/components/ui/skeleton";
import { cn } from "~/@/lib/utils";
import { SignOut } from "~/@/components/ui/sign-out";
import { ACCOUNT_LINKS, ADMIN_LINKS, signInHref } from "./site-nav-data";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** A ghost pill in the header: "Sign in", the Alerts icon. */
export const ghostPillClass = cn(
  "inline-flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-4 text-sm font-medium text-foreground transition-colors duration-fast ease-out hover:bg-foreground/[0.06]",
  focusRing,
);

/** The coral call to action in the header: "Get Premium". */
export const ctaPillClass = cn(
  "inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-primary pl-[18px] pr-3.5 text-sm font-semibold text-primary-foreground shadow-highlight transition-colors duration-fast ease-out hover:bg-primary/90",
  focusRing,
);

/**
 * The account end of the header.
 *
 * - Loading (the server HTML and first paint: the root layout passes no
 *   session): a 40px round placeholder, as before, so nothing jumps.
 * - Signed out: a ghost "Sign in" (from lg; the sheet carries it below) and
 *   the coral "Get Premium" to /pricing.
 * - Signed in: an Alerts icon link and the avatar's account menu.
 */
export const UserAuthNav = () => {
  const { data: session, status } = useSession();
  const { isPremium } = useSubscription();
  const pathname = usePathname();

  if (status === "loading") {
    return <Skeleton className="h-10 w-10 rounded-full" />;
  }

  if (!session) {
    return (
      <div className="flex items-center gap-1.5">
        <Link
          href={signInHref(pathname ?? "/")}
          prefetch={false}
          rel="nofollow"
          className={cn(ghostPillClass, "hidden lg:inline-flex")}
        >
          Sign in
        </Link>
        <Link
          href="/pricing"
          prefetch={false}
          className={cn(ctaPillClass, "hidden min-[360px]:inline-flex")}
        >
          Get Premium
          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <Link
        href="/alerts"
        prefetch={false}
        aria-label="Alerts"
        title="Alerts"
        className={cn(ghostPillClass, "hidden w-10 px-0 sm:inline-flex")}
      >
        <Bell className="h-[18px] w-[18px]" aria-hidden="true" />
      </Link>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label="Account"
            className={cn(
              "relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors duration-fast ease-out hover:bg-foreground/[0.06]",
              focusRing,
            )}
          >
            <Avatar
              name={session?.user?.name ?? "User"}
              picture={session?.user?.image ?? "/default-avatar.png"}
              size={32}
            />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="mt-2 w-60" align="end" forceMount>
          <div className="flex flex-col gap-1 px-3 py-2.5">
            <p className="truncate text-sm font-semibold leading-none">{session?.user?.name}</p>
            <p className="truncate text-xs leading-none text-muted-foreground">{session?.user?.email}</p>
          </div>
          <DropdownMenuSeparator />
          {ACCOUNT_LINKS.map((link) => (
            <DropdownMenuItem key={link.href} asChild className="cursor-pointer">
              <Link href={link.href} prefetch={false} className="w-full">
                {link.title}
              </Link>
            </DropdownMenuItem>
          ))}
          {session?.user?.isAdmin ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="font-mono text-kicker uppercase text-muted-foreground">
                Admin
              </DropdownMenuLabel>
              {ADMIN_LINKS.map((link) => (
                <DropdownMenuItem key={link.href} asChild className="cursor-pointer">
                  <Link href={link.href} prefetch={false} className="w-full">
                    {link.title}
                  </Link>
                </DropdownMenuItem>
              ))}
            </>
          ) : null}
          {!isPremium ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild className="cursor-pointer font-medium text-primary">
                <Link href="/pricing" prefetch={false} className="flex w-full items-center gap-2">
                  <Sparkles className="h-4 w-4" aria-hidden="true" />
                  Upgrade to Premium
                </Link>
              </DropdownMenuItem>
            </>
          ) : null}
          <DropdownMenuSeparator />
          <DropdownMenuItem className="p-0">
            <SignOut />
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};
