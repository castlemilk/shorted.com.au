"use client";

import React from "react";
import { usePathname } from "next/navigation";
import SiteFooter from "~/@/components/ui/site-footer";
import UpliftSiteFooter from "~/@/components/chrome/uplift/site-footer";
import { LookOnly } from "~/@/components/chrome/look-only";

export function ConditionalFooter({ copyrightYear }: { copyrightYear: number }) {
  const pathname = usePathname();

  // Roadmap and embed routes should take the full space below the nav bar.
  // The OAuth flow drops it for a different reason — see conditional-header.
  if (
    pathname.startsWith("/roadmap") ||
    pathname.startsWith("/embed") ||
    pathname.startsWith("/chart/") ||
    pathname.startsWith("/oauth/")
  )
    return null;

  // Both looks' footers are in the HTML; CSS shows one, and only that one
  // hydrates (see chrome/look-only).
  return (
    <>
      <LookOnly look="classic">
        <SiteFooter copyrightYear={copyrightYear} />
      </LookOnly>
      <LookOnly look="uplift">
        <UpliftSiteFooter copyrightYear={copyrightYear} />
      </LookOnly>
    </>
  );
}
