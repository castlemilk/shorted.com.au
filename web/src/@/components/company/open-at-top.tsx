"use client";

import { useEffect, useLayoutEffect } from "react";
import { cameBack } from "~/@/components/uplift/page/use-kept";
import { useMountedLater } from "~/@/hooks/use-mounted-later";

const useBrowserLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/**
 * Opens a stock's page at its top. Next looks at where the tab's own content starts, which is
 * under the stock's name and tabs, and leaves the window alone when that is already in sight:
 * from a list scrolled a little, the page opened below the company's name. It sits in the
 * layout, so a step between tabs does not run it. Back and Forward keep the reader's place.
 */
export function OpenAtTop() {
  const later = useMountedLater();
  useBrowserLayoutEffect(() => {
    if (later && !cameBack() && !location.hash) window.scrollTo({ top: 0, behavior: "instant" });
  }, [later]);
  return null;
}
