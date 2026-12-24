"use client";

import type { ComponentProps, ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { isPlainLeftClick } from "~/@/lib/utils";
import { Icon } from "./primitives";
import type { NavLink } from "./navigation";

/**
 * A header or footer link. For a signed-in page, a signed-out visitor's plain click goes to
 * sign-in and back; the address stays the real one and is `nofollow`, because crawlers read
 * the signed-out page (see FooterLinkItem in ui/site-footer.tsx).
 */
export function SiteLink({
  link,
  children,
  onClick,
  ...rest
}: {
  link: NavLink;
  children?: ReactNode;
} & Omit<ComponentProps<typeof Link>, "href">) {
  const router = useRouter();
  const { data: session } = useSession();
  const locked = !!link.requiresAuth && !session;
  return (
    <Link
      {...rest}
      href={link.href}
      prefetch={false}
      rel={locked ? "nofollow" : undefined}
      title={locked ? "Sign in to open" : undefined}
      onClick={(event) => {
        onClick?.(event);
        if (locked && isPlainLeftClick(event)) {
          event.preventDefault();
          router.push(`/signin?callbackUrl=${encodeURIComponent(link.href)}`);
        }
      }}
    >
      {children ?? link.label}
      {locked && !children && (
        <span className="sh-menu-lock">
          <Icon name="lock" size={12} />
        </span>
      )}
    </Link>
  );
}
