"use client";

import React from "react";
import { usePathname, useSelectedLayoutSegment } from "next/navigation";
import { UPLIFT_SEGMENT } from "~/@/lib/uplift/routes";
import SiteFooter from "~/@/components/ui/site-footer";

export function ConditionalFooter({ copyrightYear }: { copyrightYear: number }) {
  const pathname = usePathname();
  const segment = useSelectedLayoutSegment();

  // An uplift page brings its own (app/uplift/layout.tsx). Asked of the route tree, not the
  // path: the page is prerendered at one address and served at another, and only the tree
  // reads the same on the server and in the browser.
  if (segment === UPLIFT_SEGMENT) return null;

  // Roadmap and embed routes should take the full space below the nav bar.
  // The OAuth flow drops it for a different reason — see conditional-header.
  if (
    pathname.startsWith("/roadmap") ||
    pathname.startsWith("/embed") ||
    pathname.startsWith("/chart/") ||
    pathname.startsWith("/oauth/")
  )
    return null;

  return <SiteFooter copyrightYear={copyrightYear} />;
}
