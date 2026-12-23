"use client";

import { usePathname } from "next/navigation";
import { UPLIFT_PREFIX, isUpliftPath } from "./routes";

/**
 * `usePathname`, for a component both looks use. An uplift page is prerendered at `/uplift/...`
 * and served at its public address, so the server and the browser would answer differently
 * and React would find the two do not match. On any other page it is `usePathname`.
 */
export function usePublicPathname(): string | null {
  // Null outside the App Router, whatever Next's type says.
  const pathname = usePathname() as string | null;
  if (!pathname || !isUpliftPath(pathname)) return pathname;
  return pathname.slice(UPLIFT_PREFIX.length) || "/";
}
