"use client";

import { useSelectedLayoutSegments } from "next/navigation";

/**
 * The public path of the open page, for a component in the uplift layout.
 *
 * Not `usePathname`: these pages are prerendered at `/uplift/...` and served at the public
 * address, so on the server it answers one path and in the browser the other, and React
 * would find the two do not match. The segments come from the route tree, which is the same
 * on both sides.
 */
export function useUpliftPathname(): string {
  const segments = useSelectedLayoutSegments().filter((segment) => !segment.startsWith("("));
  return `/${segments.join("/")}`;
}
