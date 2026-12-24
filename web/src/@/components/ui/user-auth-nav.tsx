"use client";

import { Button } from "~/@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "~/@/components/ui/dropdown-menu";
import Avatar from "~/@/components/ui/avatar";
import { useSession } from "next-auth/react";
import { useSubscription } from "~/@/hooks/use-subscription";
import { SignIn } from "~/@/components/ui/sign-in";
import { SignOut } from "./sign-out";
import { Skeleton } from "~/@/components/ui/skeleton";
import { Sparkles } from "lucide-react";
import Link from "next/link";

export const UserAuthNav = () => {
  const { data: session, status } = useSession();
  const { isPremium } = useSubscription();

  if (status === "loading") {
    return <Skeleton className="h-10 w-10 rounded-full" />;
  }

  if (!session) {
    // Compact padding below sm so the sign-in CTA fits 320px headers.
    return <SignIn className="px-2.5 sm:px-4" />;
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="relative h-9 w-9 rounded-full p-0 border border-border/50 hover:bg-secondary transition-colors"
        >
          <Avatar
            name={session?.user?.name ?? "User"}
            picture={session?.user?.image ?? "/default-avatar.png"}
            size={36}
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56 mt-2" align="end" forceMount>
        <div className="flex flex-col space-y-1 p-3 border-b border-border/50">
          <p className="text-sm font-bold leading-none truncate">
            {session?.user?.name}
          </p>
          <p className="text-xs leading-none text-muted-foreground truncate">
            {session?.user?.email}
          </p>
        </div>
        <div className="p-1">
          <DropdownMenuItem
            asChild
            className="cursor-pointer focus:bg-secondary"
          >
            <Link href="/portfolio" prefetch={false} className="w-full">
              My Portfolio
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem
            asChild
            className="cursor-pointer focus:bg-secondary"
          >
            <Link href="/dashboards" prefetch={false} className="w-full">
              Dashboards
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem
            asChild
            className="cursor-pointer focus:bg-secondary"
          >
            <Link href="/developer" prefetch={false} className="w-full">
              Developer
            </Link>
          </DropdownMenuItem>
          <DropdownMenuItem
            asChild
            className="cursor-pointer focus:bg-secondary text-primary font-medium"
          >
            <Link href="/docs/api" prefetch={false} className="w-full">
              API Documentation
            </Link>
          </DropdownMenuItem>
          {session?.user?.isAdmin && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                asChild
                className="cursor-pointer focus:bg-secondary text-orange-700 dark:text-orange-300 font-medium"
              >
                <Link href="/admin" prefetch={false} className="w-full">
                  Admin: Sync Status
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem
                asChild
                className="cursor-pointer focus:bg-secondary text-orange-700 dark:text-orange-300 font-medium"
              >
                <Link href="/admin/enrichments" prefetch={false} className="w-full">
                  Admin: Enrichments
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem
                asChild
                className="cursor-pointer focus:bg-secondary text-orange-700 dark:text-orange-300 font-medium"
              >
                <Link href="/admin/register/politicians" prefetch={false} className="w-full">
                  Admin: Politician records
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem
                asChild
                className="cursor-pointer focus:bg-secondary text-orange-700 dark:text-orange-300 font-medium"
              >
                <Link href="/admin/register/securities" prefetch={false} className="w-full">
                  Admin: Register review
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem
                asChild
                className="cursor-pointer focus:bg-secondary text-orange-700 dark:text-orange-300 font-medium"
              >
                <Link href="/admin/market-moves" prefetch={false} className="w-full">
                  Admin: Market moves tokens
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem
                asChild
                className="cursor-pointer focus:bg-secondary text-orange-700 dark:text-orange-300 font-medium"
              >
                <Link href="/admin/api-docs" prefetch={false} className="w-full">
                  Admin: Private API docs
                </Link>
              </DropdownMenuItem>
              <DropdownMenuItem
                asChild
                className="cursor-pointer focus:bg-secondary text-orange-700 dark:text-orange-300 font-medium"
              >
                <Link href="/admin/flags" prefetch={false} className="w-full">
                  Admin: Feature flags
                </Link>
              </DropdownMenuItem>
            </>
          )}
        </div>
        {!isPremium && (
          <div className="p-1 border-t border-border/50">
            <DropdownMenuItem
              asChild
              className="cursor-pointer focus:bg-primary/10 text-primary font-medium"
            >
              <Link href="/pricing" prefetch={false} className="w-full flex items-center gap-2">
                <Sparkles className="h-4 w-4" />
                Upgrade to Premium
              </Link>
            </DropdownMenuItem>
          </div>
        )}
        <div className="p-1 border-t border-border/50">
          <DropdownMenuItem className="p-0 focus:bg-destructive/10">
            <SignOut />
          </DropdownMenuItem>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
