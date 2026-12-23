"use client";

import { type FC, useRef } from "react";
import { MainNav } from "./main-nav";
import { useFocusClearance } from "~/@/hooks/use-focus-clearance";

export interface SiteHeaderProps {
  /** Show the stock search in the pill. ConditionalHeader turns it off on "/". */
  search?: boolean;
}

/**
 * The uplift's site header: a pill that floats over the page. Today's header
 * is `~/@/components/ui/site-header`; `app/conditional-header.tsx` mounts both
 * and the page's look (`<html data-ui>`) shows one (see chrome/look-only).
 *
 * The header box is exactly 64px tall at every width (8px of air, then the
 * 56px pill), so every bar docked under it at `top-16` and every
 * `scroll-mt-*` written against 64px stays right. It is sticky at top 0, z-50,
 * above the z-30 docked bars. The box itself is transparent and lets the
 * pointer through; only the pill takes it. No position:fixed element may live
 * inside the pill: it is blurred (backdrop-filter), and a fixed child of a
 * filtered element is positioned against it, not the viewport. Menus that need
 * the viewport (the sheet, the account and theme menus) portal to <body>.
 */
const SiteHeader: FC<SiteHeaderProps> = ({ search = true }) => {
  // Keyboard focus never lands under the header's 0-64px band, on any page
  // (WCAG 2.2 SC 2.4.11). Stuck at top 0 from the first paint.
  const headerRef = useRef<HTMLElement>(null);
  useFocusClearance(headerRef, 0);

  return (
    <header
      ref={headerRef}
      className="pointer-events-none sticky top-0 z-50 h-16 w-full px-3 pt-2 md:px-6"
    >
      <MainNav search={search} />
    </header>
  );
};

export default SiteHeader;
