"use client";

import { isChromelessRoute } from "~/@/lib/chromeless-routes";
import { usePathname } from "next/navigation";
import SiteHeader from "~/@/components/ui/site-header";
import UpliftSiteHeader from "~/@/components/chrome/uplift/site-header";
import { LookOnly } from "~/@/components/chrome/look-only";
import { upliftPathFor } from "~/@/lib/ui-variant";

/** The home page's uplift twin, in case a render sees the rewritten path instead of "/". */
const UPLIFT_HOME = upliftPathFor("/");

export function ConditionalHeader() {
  const pathname = usePathname();

  // Chrome-less routes (embed, chart share, OAuth consent) render no header. The list
  // lives in @/lib/chromeless-routes, shared with every banner.
  if (isChromelessRoute(pathname)) return null;

  return (
    <>
      {pathname?.startsWith("/ownership/traders/") && (
        <a
          href="#investor-filings"
          className="hidden sr-only [body:has(#investor-filings)_&]:block focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:border focus:bg-background focus:px-4 focus:py-2 focus:text-primary focus:outline focus:outline-2 focus:outline-ring"
        >
          Skip to filings
        </a>
      )}
      {/* Both looks' headers are in the HTML; CSS shows one, and only that one
          hydrates (see chrome/look-only). */}
      <LookOnly look="classic">
        <SiteHeader />
      </LookOnly>
      <LookOnly look="uplift">
        {/* The uplift's home page has its own large search field, so the header's is off there. */}
        <UpliftSiteHeader search={pathname !== "/" && pathname !== UPLIFT_HOME} />
      </LookOnly>
    </>
  );
}
